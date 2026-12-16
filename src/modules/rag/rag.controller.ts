// src/modules/rag/rag.controller.ts
import { extname, basename } from "node:path";
import md5 from "md5";

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";

import { RagService } from "./rag.service.ts";
import { RagEvalService } from "./rag-eval.service.ts";
import { RagStorageService } from "./rag-storage.service.ts";
import {
  EvalCasesDto,
  EvalDto,
  IngestDocumentDto,
  ScanThresholdDto,
  SearchQueryDto,
  UploadDocumentDto,
} from "./rag.dto.ts";
import { CurrentUser } from "../user/currne-user.decorator.ts";
import { RequiredPermission } from "../permission/permission.decorator.ts";
import { PERMISSION_CODE_CONST } from "../../config/abac.constant.ts";
import { RAG_UPLOAD_MAX_BYTES } from "../../config/rag.constant.ts";
import { extractDocumentText, fixMultipartFilename, SUPPORTED_EXTENSIONS } from "../../utils/file-text.util.ts";
import { commonResult } from "../../utils/index.ts";
import type { JwtUser } from "../../types/jwt-user.d.ts";

/**
 * multer 传进来的文件对象。
 * 不装 @types/multer：只用这几个字段，自己声明比引一个类型包省事，
 * 也避免和 @types/express v5 的版本冲突。
 */
interface UploadedFileLike {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/**
 * 全局没有注册 ValidationPipe，所以在这里局部挂一个。
 * transform: true 让 query 上的 "5" 变成数字，whitelist 丢掉多余字段。
 */
@Controller("rag")
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class RagController {
  constructor(
    private readonly ragService: RagService,
    private readonly ragEvalService: RagEvalService,
    private readonly storageService: RagStorageService,
  ) {}

  /** 导入文档（文本内容），重复导入同一内容会被跳过 */
  @Post("documents")
  @RequiredPermission(PERMISSION_CODE_CONST.RAG_UPLOAD)
  async ingest(@Body() dto: IngestDocumentDto, @CurrentUser() user: JwtUser) {
    // 没显式指定授权角色时，默认授权给导入者自己的角色，避免刚传完自己搜不到
    const roleIds = dto.roleIds ?? (await this.ragService.resolveRoleIds(user));

    const result = await this.ragService.ingestDocument({
      title: dto.title,
      sourceType: dto.sourceType,
      sourcePath: dto.sourcePath ?? null,
      content: dto.content,
      roleIds,
      aclExplicit: dto.roleIds !== undefined,
    });

    return commonResult(200, result.skipped ? "内容未变化，已跳过" : "导入成功", result);
  }

  /**
   * 上传文件导入：multipart/form-data，字段名固定为 file。
   *
   * 流程：接文件 → 按扩展名解析成文本 → 落盘存原文件 → 走和文本导入完全相同的 ingestDocument。
   * 为什么不复用 dto.content：解析、编码、扫描件校验这些脏活必须留在服务端，
   * 前端只负责把文件传上来；否则每个调用方都要自己处理 GBK、PDF 抽文字这些坑。
   */
  @Post("documents/upload")
  @RequiredPermission(PERMISSION_CODE_CONST.RAG_UPLOAD)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: RAG_UPLOAD_MAX_BYTES, files: 1 } }))
  async upload(
    @UploadedFile() file: UploadedFileLike | undefined,
    @Body() dto: UploadDocumentDto,
    @CurrentUser() user: JwtUser,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException(`没有收到文件，字段名必须是 file，支持 ${SUPPORTED_EXTENSIONS.join(" / ")}`);
    }

    // 解析：不支持的扩展名、扫描件 PDF、GBK 编码都在这一步处理掉
    // 文件名先修一次：multer 按 latin1 解 multipart 文件名，中文会变乱码
    const filename = fixMultipartFilename(file.originalname);
    const extracted = await extractDocumentText(file.buffer, filename);

    const fallbackTitle = basename(filename, extname(filename));
    const title = dto.title?.trim() || fallbackTitle;

    const roleIds = this.parseRoleIds(dto.roleIds) ?? (await this.ragService.resolveRoleIds(user));

    // 落盘用的是「解析后文本」的 md5，和 ingestDocument 的幂等键一致，
    // 同一份内容换个文件名再传，文件也会落在同一个目录里，不会重复占磁盘
    const sourcePath = await this.storageService.save(file.buffer, filename, md5(extracted.text));

    const result = await this.ragService.ingestDocument({
      title,
      sourceType: extracted.sourceType,
      sourcePath,
      content: extracted.text,
      roleIds,
      aclExplicit: dto.roleIds !== undefined,
    });

    return commonResult(200, result.skipped ? "内容未变化，已跳过（原文件已存）" : "上传导入成功", {
      ...result,
      title,
      sourceType: extracted.sourceType,
      sourcePath,
      size: file.size,
      chars: extracted.text.length,
      pageCount: extracted.pageCount ?? null,
    });
  }

  /** "1,2" / "[1,2]" / "1" 都接受；解析不出来就返回 null，交回默认授权逻辑 */
  private parseRoleIds(raw?: string): number[] | null {
    if (!raw?.trim()) return null;

    const text = raw.trim().replace(/^\[|\]$/g, "");
    const ids = text
      .split(/[,;\s]+/)
      .map((item) => Number(item.replace(/["']/g, "")))
      .filter((id) => Number.isInteger(id) && id > 0);

    return ids.length ? [...new Set(ids)] : null;
  }

  /** 调试用检索接口：直接看到分数和命中内容，调阈值靠它 */  @Get("search")
  @RequiredPermission(PERMISSION_CODE_CONST.RAG_VIEW)
  async search(@Query() query: SearchQueryDto, @CurrentUser() user: JwtUser) {
    const hits = await this.ragService.retrieve(query.q, user, query.topK);

    return commonResult(
      200,
      hits.length ? "检索成功" : "没有命中（可能是没容可查，或分数都低于阈值）",
      {
        query: query.q,
        count: hits.length,
        hits: hits.map((hit) => ({
          score: Number(hit.score.toFixed(4)),
          bm25Score: Number(hit.bm25Score.toFixed(2)),
          rerankScore: hit.rerankScore,
          fusedScore: Number(hit.fusedScore.toFixed(5)),
          matchType: hit.matchType,
          documentId: hit.documentId,
          title: hit.title,
          // 调试检索时也要能看出命中的是哪一节，否则「第 137 段」回查不到
          fileName: hit.sourcePath?.split("/").pop() ?? null,
          headingPath: hit.headingPath,
          chunkIndex: hit.chunkIndex,
          preview: hit.content.slice(0, 120).replace(/\n/g, " "),
          content: hit.content,
        })),
      },
    );
  }

  /** 批量评估：一次传多个问题，返回每题 topK 与分数 */
  @Post("eval")
  @RequiredPermission(PERMISSION_CODE_CONST.RAG_VIEW)
  async evaluate(@Body() dto: EvalDto, @CurrentUser() user: JwtUser) {
    const results = await this.ragService.evaluate(dto.questions, user, dto.topK);

    return commonResult(200, "评估完成", {
      total: results.length,
      hitCount: results.filter((item) => item.hitCount > 0).length,
      results,
    });
  }

  /**
   * 跑带标准答案的评估集。
   * 和上面的 /eval 区别：/eval 只回分数，看不出对错；这个会按 keywords 判定命中，
   * 直接给召回率、拒答率和失败清单。
   */
  @Post("eval/cases")
  @RequiredPermission(PERMISSION_CODE_CONST.RAG_VIEW)
  async evaluateCases(@Body() dto: EvalCasesDto, @CurrentUser() user: JwtUser) {
    const { results, summary } = await this.ragEvalService.runCases(dto.cases, user, dto.topK);
    return commonResult(200, "评估完成", { summary, results });
  }

  /**
   * 阈值扫描：固定一次召回，内存里反复过滤，扫出 0.30~0.65 的命中曲线。
   * 不用改常量重启服务，这就是它存在的理由。
   */
  @Post("eval/scan")
  @RequiredPermission(PERMISSION_CODE_CONST.RAG_VIEW)
  async scanThreshold(@Body() dto: ScanThresholdDto, @CurrentUser() user: JwtUser) {
    const scan = await this.ragEvalService.scanThreshold(dto.cases, user, {
      from: dto.from,
      to: dto.to,
      step: dto.step,
      topK: dto.topK,
    });

    return commonResult(200, "扫描完成", {
      ...scan,
      markdown: this.ragEvalService.toMarkdown(scan),
    });
  }

  /** 文档列表（按当前用户的角色授权过滤，和检索同口径） */
  @Get("documents")
  @RequiredPermission(PERMISSION_CODE_CONST.RAG_VIEW)
  async list(
    @CurrentUser() user: JwtUser,
    @Query("page") page?: string,
    @Query("size") size?: string,
  ) {
    const result = await this.ragService.listDocuments(user, Number(page) || 1, Number(size) || 20);
    return commonResult(200, "查询成功", result);
  }

  /** 删除文档及其分块、授权 */
  @Delete("documents/:id")
  @RequiredPermission(PERMISSION_CODE_CONST.RAG_UPLOAD)
  async remove(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const result = await this.ragService.removeDocument(id, user);
    return commonResult(200, "删除成功", result);
  }

  /** 重建向量：只在模型或维度变更后需要 */
  @Post("documents/:id/reembed")
  @RequiredPermission(PERMISSION_CODE_CONST.RAG_UPLOAD)
  async reembed(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const result = await this.ragService.reembedDocument(id, user);
    return commonResult(200, `重算完成，共 ${result.reembedded} 块`, result);
  }
}

