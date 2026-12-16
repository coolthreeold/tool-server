// src/modules/rag/rag.service.ts
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import md5 from "md5";

import { RagChunk, RagDocument, RagDocumentRole, type SourceType } from "./rag.entity.ts";
import { EmbeddingService } from "../embedding/embedding.service.ts";
import { RerankService } from "./rerank.service.ts";
import { RagStorageService } from "./rag-storage.service.ts";
import { User } from "../user/user.entity.ts";
import { splitMarkdown } from "../../utils/splitter.util.ts";
import { bufferToVector, dot, vectorToBuffer } from "../../utils/vector.util.ts";
import { Bm25Index, rrfFuse } from "../../utils/bm25.util.ts";
import {
  BM25_COMMON_DF_RATIO,
  BM25_MIN_COVERAGE,
  RAG_CANDIDATE_LIMIT,
  RAG_MIN_SCORE,
  RAG_TOP_K,
  RERANK_MAX_CANDIDATES,
  RERANK_MIN_SCORE,
  RRF_K,
} from "../../config/rag.constant.ts";
import type { JwtUser } from "../../types/jwt-user.d.ts";

export interface IngestDocumentOption {
  title: string;
  sourceType: SourceType;
  sourcePath?: string | null;
  content: string;
  roleIds: number[];
  /** 调用方是否显式传了 roleIds：决定「内容未变」时要不要覆盖授权，避免默认值把已有授权冲掉 */
  aclExplicit: boolean;
}

export interface IngestResult {
  documentId: number;
  skipped: boolean;
  chunkCount: number;
  tokensUsed: number;
}

/** 一条召回结果 */
export interface RagHit {
  chunkId: number;
  documentId: number;
  title: string;
  chunkIndex: number;
  /** 这一块在文档里的标题路径，如「报销标准 / 住宿费」；无标题的文档为空串 */
  headingPath: string;
  /** 源文件相对路径，如 8f/8f84…/差旅报销管理规范.md；正文导入的文档为 null */
  sourcePath: string | null;
  /** 融合后的排序分（RRF，无绝对意义，只用于比较先后） */
  fusedScore: number;
  /** 余弦相似度，BM25 独有命中时为 0 */
  score: number;
  /** BM25 分，向量独有命中时为 0 */
  bm25Score: number;
  /** LLM 重排分 0~10；未重排或重排失败时为 null */
  rerankScore: number | null;
  /** 命中来源，排查「为什么这条排第一」时看它 */
  matchType: "vector" | "bm25" | "both";
  content: string;
}

/**
 * 兜底解析：从块内容开头的「【文档标题 / 章节 / 子章节】」里取出章节路径。
 *
 * 只服务于 headingPath 为空的老数据（加这一列之前导入的块）。
 * 前缀格式由 splitter.util.ts 保证：`/` 分隔，首段是文档标题。
 * 因此拿掉首段即可得到章节；只有一段说明整块的标题就是文档名，章节为空。
 */
export const sectionOfContent = (content: string, docTitle: string): string => {
  const matched = /^【([^】\n]*)】/.exec(content);
  if (!matched) return "";

  const parts = matched[1].split("/").map((part) => part.trim()).filter(Boolean);
  if (parts.length <= 1) return "";
  if (parts[0] === docTitle.trim()) return parts.slice(1).join(" / ");

  // 首段对不上文档标题（标题被改过），保守地把整串当章节路径
  return parts.join(" / ");
};

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);
  /** 进程内 BM25 倒排索引，按需构建，写入类操作用 invalidateBm25Index() 失效 */
  private bm25Index: Bm25Index | null = null;

  constructor(
    @InjectRepository(RagDocument)
    private readonly docRepo: Repository<RagDocument>,
    @InjectRepository(RagChunk)
    private readonly chunkRepo: Repository<RagChunk>,
    @InjectRepository(RagDocumentRole)
    private readonly docRoleRepo: Repository<RagDocumentRole>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly embeddingService: EmbeddingService,
    private readonly rerankService: RerankService,
    private readonly storageService: RagStorageService,
  ) {}

  /**
   * 取用户当前拥有的角色 id。
   * JWT 里只有 permissions 没有角色，所以必须回查一次（一次请求一次，成本可接受）。
   */
  async resolveRoleIds(user: JwtUser): Promise<number[]> {
    const found = await this.userRepo.findOne({
      where: { id: user.userId },
      relations: { roles: true },
    });

    if (!found) return [];
    return (found.roles ?? []).filter((role) => role.status).map((role) => role.id);
  }

  /** 导入：判重 → 切分 → 落文档 → 向量化 → upsert → 回写状态 */
  async ingestDocument(option: IngestDocumentOption): Promise<IngestResult> {
    const content = option.content.trim();
    if (!content) throw new BadRequestException("文档内容为空");

    // 幂等键取内容 hash：标题可以随便改，内容不变就不重算
    const fileHash = md5(content);

    const same = await this.docRepo.findOne({ where: { fileHash }, order: { id: "DESC" } });
    if (same?.status === "ready") {
      // 内容没变但显式指定了新的授权角色 → 只更新授权，不重算向量
      if (option.aclExplicit && option.roleIds.length) {
        await this.saveAcl(same.id, option.roleIds);
      }
      // 文件路径也要跟上：同一份内容用新文件名再传一次时，磁盘上已经存了新文件，
      // DB 里还留着旧路径的话，删文档就删不掉真正存在的那份
      if (option.sourcePath && option.sourcePath !== same.sourcePath) {
        await this.docRepo.update({ id: same.id }, { sourcePath: option.sourcePath });
      }
      return { documentId: same.id, skipped: true, chunkCount: same.chunkCount, tokensUsed: 0 };
    }

    // 先切分：切不出东西就别建记录了
    const chunks = splitMarkdown(content, option.title);
    if (!chunks.length) {
      throw new BadRequestException(
        "文档内容无法切分：要么全文只有一个标题没有正文，要么换行不是真实的 \\n（注意 JSON 里不要写成字面量 \\\\n）",
      );
    }

    // 同内容但上次没跑完 → 复用那条记录，避免失败重试造出一堆孤儿文档
    const doc =
      same ??
      (await this.docRepo.save(
        this.docRepo.create({
          title: option.title,
          sourceType: option.sourceType,
          sourcePath: option.sourcePath ?? null,
          fileHash,
          status: "chunking",
          chunkCount: 0,
        }),
      ));

    if (same) {
      await this.docRepo.update({ id: doc.id }, { title: option.title, sourcePath: option.sourcePath ?? null });
    }

    const tokensBefore = this.embeddingService.usedTokens;

    try {
      const vectors = await this.embeddingService.embedTexts(chunks.map((c) => c.content));

      await this.chunkRepo
        .createQueryBuilder()
        .insert()
        .into(RagChunk)
        .values(
          chunks.map((chunk, index) => ({
            documentId: doc.id,
            chunkIndex: index,
            content: chunk.content,
            // 切分器已经算出标题路径（section），存下来才能标引用位置
            headingPath: chunk.section ?? "",
            embedding: vectorToBuffer(vectors[index]),
            embeddingModel: this.embeddingService.currentModel,
            embeddingDim: this.embeddingService.currentDim,
            // 中文场景 1 字 ≈ 1 token，这里只用于 prompt 预算，不需要精确
            tokenCount: chunk.content.length,
          })),
        )
        // 冲突判定列必须和唯一索引 uk_chunk_doc_seq 一致，否则 MySQL 直接报错
        .orUpdate(
          ["content", "headingPath", "embedding", "embeddingModel", "embeddingDim", "tokenCount"],
          ["documentId", "chunkIndex"],
        )
        .execute();

      // 内容变短时，多出来的旧块要删掉，否则会留下上一版的残留
      await this.chunkRepo
        .createQueryBuilder()
        .delete()
        .from(RagChunk)
        .where("documentId = :documentId", { documentId: doc.id })
        .andWhere("chunkIndex >= :count", { count: chunks.length })
        .execute();

      await this.saveAcl(doc.id, option.roleIds);
      await this.docRepo.update({ id: doc.id }, { status: "ready", chunkCount: chunks.length });
      this.invalidateBm25Index();

      return {
        documentId: doc.id,
        skipped: false,
        chunkCount: chunks.length,
        tokensUsed: this.embeddingService.usedTokens - tokensBefore,
      };
    } catch (error) {
      // 失败留痕，下次按 status 扫出来重跑
      await this.docRepo.update({ id: doc.id }, { status: "failed" });
      this.logger.error(`文档导入失败 documentId=${doc.id}: ${String(error)}`);
      throw error;
    }
  }

  /** 覆盖式写入文档授权关系 */
  private async saveAcl(documentId: number, roleIds: number[]): Promise<void> {
    await this.docRoleRepo.delete({ documentId });

    const unique = [...new Set(roleIds)].filter((id) => Number.isInteger(id) && id > 0);
    if (!unique.length) return;

    await this.docRoleRepo.insert(unique.map((roleId) => ({ documentId, roleId })));
  }

  /**
   * 检索核心：向量 + BM25 双路召回，RRF 融合。
   *
   * 为什么需要第二路：向量模型对「专有编号、错误码、金额、条款号」这类字面 token
   * 不敏感——「ERR-1024」和「ERR-1025」在向量空间里几乎重合。BM25 只看字面，
   * 正好互补。两路的排序各有所长，所以用 RRF 按名次融合，而不是把分数量纲不同
   * 的两个数字相加。
   *
   * 权限过滤仍然最先做：BM25 索引是全库的，但检索时只允许在 ACL 放行的文档集合里取。
   */
  /**
   * 阈值扫描时用的参数覆盖。
   * 只给评估用：minScore 传 0 才能拿到「低于阈值会被丢掉的块」的真实分数，
   * rerank 关掉才能保证测到的是向量/BM25 本身的召回能力，而不是重排兜的底。
   */
  async retrieve(
    query: string,
    user: JwtUser,
    topK: number = RAG_TOP_K,
    opts: { minScore?: number; rerank?: boolean; candidateLimit?: number } = {},
  ): Promise<RagHit[]> {
    const minScore = opts.minScore ?? RAG_MIN_SCORE;
    const candidateLimit = opts.candidateLimit ?? RAG_CANDIDATE_LIMIT;
    const useRerank = opts.rerank ?? true;

    const text = query.trim();
    if (!text) return [];

    const queryVector = await this.embeddingService.embedText(text);

    // 超管不受文档授权限制；普通用户必须命中自己某个角色
    const roleIds = user.isSuperAdmin ? null : await this.resolveRoleIds(user);
    if (roleIds && roleIds.length === 0) return [];

    const builder = this.chunkRepo
      .createQueryBuilder("c")
      .innerJoin(RagDocument, "d", "d.id = c.documentId")
      .select("c.id", "chunkId")
      .addSelect("c.documentId", "documentId")
      .addSelect("c.chunkIndex", "chunkIndex")
      .addSelect("c.content", "content")
      .addSelect("c.headingPath", "headingPath")
      .addSelect("c.embedding", "embedding")
      .addSelect("d.title", "title")
      .addSelect("d.sourcePath", "sourcePath")
      .where("d.status = :status", { status: "ready" })
      .andWhere("c.embedding IS NOT NULL");

    if (roleIds) {
      builder.andWhere(
        `EXISTS (
           SELECT 1 FROM rag_document_role r
           WHERE r.documentId = c.documentId AND r.roleId IN (:...roleIds)
         )`,
        { roleIds },
      );
    }

    const rows = await builder.getRawMany<{
      chunkId: number;
      documentId: number;
      chunkIndex: number;
      content: string;
      headingPath: string;
      embedding: Buffer;
      title: string;
      sourcePath: string | null;
    }>();

    if (!rows.length) return [];

    if (rows.length > 20_000) {
      this.logger.warn(`检索候选 ${rows.length} 条，全量打分已开始变慢，考虑内存缓存或向量库`);
    }

    const rowById = new Map(rows.map((row) => [row.chunkId, row]));

    // ---- 第一路：向量 ----
    const vectorScored = rows
      .map((row) => ({ chunkId: row.chunkId, score: dot(queryVector, bufferToVector(row.embedding)) }))
      .filter((item) => item.score >= minScore)
      .sort((a, b) => b.score - a.score || a.chunkId - b.chunkId)
      .slice(0, candidateLimit);

    // ---- 第二路：BM25（只在 ACL 放行的文档里取）----
    const index = await this.getBm25Index();
    const bm25Hits = index.search(text, {
      allowedDocumentIds: new Set(rows.map((row) => row.documentId)),
      limit: candidateLimit,
      minCoverage: BM25_MIN_COVERAGE,
      commonDfRatio: BM25_COMMON_DF_RATIO,
    });

    // 两路都没捞到东西，才算真的没命中
    if (!vectorScored.length && !bm25Hits.length) return [];

    // ---- 融合：RRF 只看名次，免疫两路分数量纲不同 ----
    const fused = rrfFuse(
      [vectorScored.map((item) => item.chunkId), bm25Hits.map((item) => item.chunkId)],
      RRF_K,
    );

    const vectorScoreById = new Map(vectorScored.map((item) => [item.chunkId, item.score]));
    const bm25ById = new Map(bm25Hits.map((item) => [item.chunkId, item]));

    const hits: RagHit[] = [];
    for (const [chunkId, fusedScore] of fused) {
      const row = rowById.get(chunkId);
      if (!row) continue;

      const vectorScore = vectorScoreById.get(chunkId) ?? 0;
      const bm25Score = bm25ById.get(chunkId)?.score ?? 0;

      hits.push({
        chunkId,
        documentId: row.documentId,
        title: row.title,
        chunkIndex: row.chunkIndex,
        headingPath: row.headingPath || sectionOfContent(row.content, row.title),
        sourcePath: row.sourcePath ?? null,
        fusedScore,
        score: vectorScore,
        bm25Score,
        rerankScore: null,
        matchType: vectorScore && bm25Score ? "both" : bm25Score ? "bm25" : "vector",
        content: row.content,
      });
    }

    // 融合分降序；同分按文档 + 序号稳定排序，避免两次请求结果抖动
    hits.sort((a, b) => b.fusedScore - a.fusedScore || a.documentId - b.documentId || a.chunkIndex - b.chunkIndex);

    // 重排：在融合结果里取前 N 个再看一遍「到底哪块真能回答问题」，然后出最终 topK
    const ranked = useRerank ? await this.applyRerank(text, hits) : hits;
    return ranked.slice(0, topK);
  }

  /**
   * 有重排分就按重排分排，没有就保持融合顺序。
   * 重排只看前 RERANK_MAX_CANDIDATES 个候选，后面的动都不动（它们本来也进不了 topK）。
   */
  private async applyRerank(query: string, hits: RagHit[]): Promise<RagHit[]> {
    if (!hits.length || !this.rerankService.enabled) return hits;

    // 单条候选也要过重排：只剩一条时没有任何名次可以参考，「这条到底能不能回答」只能靠模型判。
    // 实测反面案例：「系统支持哪些支付方式」只被 BM25 bigram 蹭到「会议室预定规范/预定方式」一条，
    // 旧逻辑 `hits.length <= 1` 直接放行，于是负样本以 0 分混进结果。
    // 唯一免检的情况：这一条本身就过了向量阈值（两路都认可），这时省一次 LLM 调用。
    if (hits.length === 1 && hits[0].score >= RAG_MIN_SCORE) return hits;

    const window = hits.slice(0, RERANK_MAX_CANDIDATES);
    const scores = await this.rerankService.rerank(
      query,
      window.map((hit) => ({ chunkId: hit.chunkId, content: hit.content })),
    );
    if (!scores.size) return hits;

    for (const hit of window) {
      // window 内的候选是**整批**提交给模型的，模型没给分说明它认为这条回答不了问题，
      // 所以填 0（等同「判 0 分」），而不是留 null。
      // 之前留 null，配合下面的 `?? Infinity` 会让「纯 BM25 弱命中」以 0 分混进结果：
      // 实测「系统支持哪些支付方式」只靠 bigram 命中「会议室预定规范/预定方式」块（BM25 4.13，
      // 向量分 0，模型没给分），结果被当成有效命中返回，评估集拒答率因此掉到 0.75。
      hit.rerankScore = scores.get(hit.chunkId) ?? 0;
    }

    // 重排认为「这段回答不了这个问题」的块直接丢掉。
    // 注意：**全部为 0 时返回空是正确的**，不是 bug——那说明语料里确实没有相关内容，
    // 让模型拿到 5 段无关上下文只会编答案（评估集里的「公司年会报销吗」「ERR-9999」就是靠这条挡住的）。
    // 不会误杀：重排整体失败时 scores.size === 0，上面已经提前 return 了。
    // rerankScore === null 只会出现在 window 之外（本来也进不了 topK），用 `?? Infinity` 保住不被误杀。
    const kept = hits.filter((hit) => (hit.rerankScore ?? Number.POSITIVE_INFINITY) >= RERANK_MIN_SCORE);

    // 重排分有值的一律排前面；同分回落到融合分，保证结果稳定
    return [...kept].sort((a, b) => {
      const diff = (b.rerankScore ?? -1) - (a.rerankScore ?? -1);
      return diff || b.fusedScore - a.fusedScore || a.documentId - b.documentId;
    });
  }

  /**
   * BM25 索引按需构建、进程内缓存。
   * 失效点：导入、删除、重算向量——这三个动作都会改变 chunk 内容或集合。
   */
  private async getBm25Index(): Promise<Bm25Index> {
    if (this.bm25Index) return this.bm25Index;

    const rows = await this.chunkRepo
      .createQueryBuilder("c")
      .innerJoin(RagDocument, "d", "d.id = c.documentId")
      .select("c.id", "chunkId")
      .addSelect("c.documentId", "documentId")
      .addSelect("c.content", "content")
      .where("d.status = :status", { status: "ready" })
      .getRawMany<{ chunkId: number; documentId: number; content: string }>();

    const index = new Bm25Index();
    index.build(rows);
    this.bm25Index = index;

    this.logger.log(`BM25 索引已构建：${index.size} 个 chunk`);
    return index;
  }

  /** chunk 集合或内容变了就调用它，下次检索会重建索引 */
  private invalidateBm25Index(): void {
    this.bm25Index = null;
  }

  /** 文档列表，给管理页用 */
  /**
   * 文档列表。
   *
   * 之前这里没有 ACL：普通用户翻列表能看到全公司所有文档的标题和源文件名，
   * 而检索却严格按角色过滤——等于把「检索时辛苦挡住的东西」在列表页白送一遍。
   * 现在用和检索完全相同的 EXISTS 子查询，两个入口口径一致，不会再出现
   * 「列表里有、搜不到」或「搜得到、列表里看不到」的错位。
   */
  async listDocuments(user: JwtUser, page = 1, size = 20) {
    const roleIds = user.isSuperAdmin ? null : await this.resolveRoleIds(user);
    // 一个角色都没有的用户不该看到任何文档，直接短路，省一次全表 EXISTS
    if (roleIds && !roleIds.length) return { list: [], total: 0, page, size };

    const builder = this.docRepo
      .createQueryBuilder("d")
      .orderBy("d.id", "DESC")
      .skip((page - 1) * size)
      .take(size);

    if (roleIds) {
      builder.andWhere(
        `EXISTS (
           SELECT 1 FROM rag_document_role r
           WHERE r.documentId = d.id AND r.roleId IN (:...roleIds)
         )`,
        { roleIds },
      );
    }

    const [list, total] = await builder.getManyAndCount();
    return { list, total, page, size };
  }

  /**
   * 取文档并校验当前用户是否有权操作它。
   * 删除、重建向量这类破坏性动作必须走它：
   * 光靠接口上的 RAG:CREATE 只能证明「他是能上传的人」，证明不了「这份文档归他管」。
   */
  private async findDocumentForUser(id: number, user: JwtUser) {
    const doc = await this.docRepo.findOne({ where: { id } });
    if (!doc) throw new NotFoundException("文档不存在");
    if (user.isSuperAdmin) return doc;

    const roleIds = await this.resolveRoleIds(user);
    if (!roleIds.length) throw new ForbiddenException("无权操作该文档");

    const allowed = await this.docRoleRepo
      .createQueryBuilder("r")
      .where("r.documentId = :id", { id })
      .andWhere("r.roleId IN (:...roleIds)", { roleIds })
      .getOne();

    if (!allowed) throw new ForbiddenException("无权操作该文档");
    return doc;
  }

  async removeDocument(id: number, user: JwtUser) {
    const doc = await this.findDocumentForUser(id, user);

    await this.chunkRepo.delete({ documentId: id });
    await this.docRoleRepo.delete({ documentId: id });
    await this.docRepo.delete({ id });
    this.invalidateBm25Index();

    // 连带删原始文件：数据库记录是权威，但磁盘上的文件没人管就会一直堆着
    const fileRemoved = await this.storageService.remove(doc.sourcePath);

    return { documentId: id, fileRemoved };
  }

  /** 只重算模型/维度不一致的块，换模型后用它 */
  async reembedDocument(id: number, user: JwtUser) {
    // 重建向量会覆盖别人正在用的数据，权限校验和删除同级，不能只看接口上的码
    await this.findDocumentForUser(id, user);

    const stale = await this.chunkRepo
      .createQueryBuilder("c")
      .where("c.documentId = :id", { id })
      .andWhere("(c.embeddingModel != :model OR c.embeddingDim != :dim OR c.embedding IS NULL)", {
        model: this.embeddingService.currentModel,
        dim: this.embeddingService.currentDim,
      })
      .getMany();

    if (!stale.length) return { documentId: id, reembedded: 0 };

    const vectors = await this.embeddingService.embedTexts(stale.map((c) => c.content));

    for (let i = 0; i < stale.length; i++) {
      stale[i].embedding = vectorToBuffer(vectors[i]);
      stale[i].embeddingModel = this.embeddingService.currentModel;
      stale[i].embeddingDim = this.embeddingService.currentDim;
    }
    await this.chunkRepo.save(stale);

    return { documentId: id, reembedded: stale.length };
  }

  /** 批量评估：一次跑完所有问题，输出 topK 与分数，用来定阈值 / 调切分 */
  async evaluate(questions: string[], user: JwtUser, topK = RAG_TOP_K) {
    const results = [];

    for (const question of questions) {
      const hits = await this.retrieve(question, user, topK);
      results.push({
        question,
        hitCount: hits.length,
        topScore: hits[0]?.score ?? 0,
        hits: hits.map((hit) => ({
          score: Number(hit.score.toFixed(4)),
          bm25Score: Number(hit.bm25Score.toFixed(2)),
          rerankScore: hit.rerankScore,
          matchType: hit.matchType,
          title: hit.title,
          chunkIndex: hit.chunkIndex,
          preview: hit.content.slice(0, 80).replace(/\n/g, " "),
        })),
      });
    }

    return results;
  }
}

