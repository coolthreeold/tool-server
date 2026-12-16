import { BadRequestException, ExecutionContext, Injectable } from "@nestjs/common";
import { In } from "typeorm";
import { InjectRepository } from "@nestjs/typeorm";
import  { ConfigService } from "@nestjs/config";
import { Repository } from "typeorm";
import { Conversation, Message } from "./ai.entity.ts";
import OpenAI, { APIUserAbortError } from "openai";
import { CreateConversationDto, CreateMessageDto } from "./ai-create.dto.ts";
import { ResponseConversationDto, ResponseMessageDto } from "./ai-response.dto.ts";
import { CONTEXT_TOKEN_BUDGET } from "../../config/ai.tonstant.ts";
import { ChatCompletionMessageParam } from "openai/resources";
import type { RagHit } from "../rag/rag.service.ts";

export interface AiMessageParam {
  role: "user" | "assistant" | "system";
  content: string;
}

/**
 * 引用里给用户看的「文件名」：优先取源文件名，正文导入（没有源文件）时退回文档标题。
 * 为什么不用 title：上传时 title 可能被改成「报销制度（内部版）」这类与磁盘文件
 * 不一致的名字，用户拿着这个别名去文件夹里根本搜不到对应文件。
 */
const fileNameOf = (hit: RagHit): string => {
  const base = hit.sourcePath?.split("/").pop()?.trim();
  return base || `《${hit.title}》`;
};

/**
 * 去掉块内容开头的「【文档标题 / 章节】」前缀。
 *
 * 那个前缀是给向量看的（让脱离上下文的一块也能被理解），属于展示格式；
 * 位置信息现在由 headingPath 单独给出，正文里再重复一遍既费 token，
 * 又容易让模型以为这是两份不同来源（同一标题连着出现两次）。
 * 只在「前缀首段确实等于文档标题」时才剥，否则原样保留——
 * 用户上传的正文本来就以【备注】开头的情况不能被误伤。
 */
const stripTitlePrefix = (content: string, docTitle: string): string => {
  const matched = /^【([^】\n]*)】[^\S\n]*\n?/.exec(content);
  if (!matched) return content;

  const head = matched[1].split("/")[0]?.trim();
  if (head !== docTitle.trim()) return content;

  return content.slice(matched[0].length).trim();
};

@Injectable()
export class AiService {
  private client: OpenAI;

  constructor(
    @InjectRepository(Conversation)
    private readonly conversationRepo: Repository<Conversation>,
    @InjectRepository(Message)
    private readonly messageRepo: Repository<Message>,
    private readonly configService: ConfigService
  ) {
    this.client = new OpenAI({
      apiKey: this.configService.get("AI_API_KEY"),
      baseURL: this.configService.get("AI_BASE_URL"),
      timeout: 12_000
    });
  }

  findConversation(id: number, userId: number) {
    return this.conversationRepo.findOne({ where: { id, userId }})
  }

  // 获取会话列表
  async getConversations(userId: number) {
    const conversations = await this.conversationRepo.find({
      where: { userId },
      order: { createdAt: "DESC" },
    });

    if (!conversations) {
      return [];
    }

    return conversations;
  }

  // 创建会话
  async createConversation(dto: CreateConversationDto): Promise<ResponseConversationDto> {
    const conversation = await this.conversationRepo.create(dto);
    const savedConversation = await this.conversationRepo.save(conversation);

    if (!savedConversation) {
      throw new BadRequestException("创建会话失败");
    }

    return ResponseConversationDto.from(savedConversation);
  }

  async updateConversation(body: { id: number; title: string }) {
    const conversation = await this.conversationRepo.findOne({ where: { id: body.id }});
    if (!conversation) {
      throw new BadRequestException("会话不存在");
    }

    conversation.title = body.title;
    const savedConversation = await this.conversationRepo.save(conversation);

    if (!savedConversation) {
      throw new BadRequestException("更新会话失败");
    }

    return ResponseConversationDto.from(savedConversation);
  }

  async createMessage(dto: CreateMessageDto) {
    const message = await this.messageRepo.create({
      conversationId: dto.conversationId,
      role: dto.role,
      content: dto.content,
      promptTokens: dto.promptTokens ?? 0,
      completionTokens: dto.completionTokens ?? 0,
      totalTokens: dto.totalTokens ?? 0,
      status: dto.status,
    });

    const savedMessage = await this.messageRepo.save(message);

    if (!savedMessage) {
      throw new BadRequestException("创建消息失败");
    }

    return ResponseMessageDto.from(savedMessage);
  }

  historyMessages(conversationId: number): Promise<Message[]> {
    return this.messageRepo.find({
      where: { conversationId, status: "completed" },
      order: { createdAt: "ASC" }
    });
  }

  /**
   * 重新生成前的归属校验：消息必须属于该会话，会话必须属于当前用户。
   * 只校验 messageId 是不够的——id 是全局自增的，
   * 拿到别人的 messageId 就能读别人的对话，必须一路校验到 userId。
   */
  async findRegenerateTarget(messageId: number, conversationId: number, userId: number) {
    const message = await this.messageRepo.findOne({ where: { id: messageId, conversationId } });
    // 只有 assistant 才能重生成：重新生成一条用户提问没有语义
    if (!message || message.role !== "assistant") return null;

    const conversation = await this.conversationRepo.findOne({ where: { id: conversationId, userId } });
    if (!conversation) return null;

    return { message, conversation };
  }

  /**
   * 取「目标回答之前」的历史。
   * 用 id < messageId 而不是 createdAt < message.createdAt：datetime 只到秒，
   * 同一秒内连续插入的两条记录时间戳完全相同，比不出先后，
   * 容易把目标回答自己带进上下文（等于让模型参考自己要重写的那版）。
   * id 是自增的，才是真实的插入顺序。
   */
  historyBefore(conversationId: number, beforeMessageId: number): Promise<Message[]> {
    return this.messageRepo
      .createQueryBuilder("m")
      .where("m.conversationId = :conversationId", { conversationId })
      .andWhere("m.status = :status", { status: "completed" })
      .andWhere("m.id < :beforeMessageId", { beforeMessageId })
      .orderBy("m.id", "ASC")
      .getMany();
  }

  /**
   * 重新生成的落库方式：原地覆盖同一条记录，不插新回答。
   * 1) 会话历史是上下文的唯一来源。插新行会让一条提问下并存两版回答，
   *    下次提问时两版都喂给模型，模型会看到自己两种说法，输出跟着漂移；
   * 2) id 稳定 → 前端 key 不变、不用删旧行、不会留孤儿消息。
   * 代价是旧回答不再保留，所以只在「新回答完整成功」时调用它。
   */
  async replaceMessage(
    id: number,
    patch: { content: string; promptTokens: number; completionTokens: number; totalTokens: number }
  ): Promise<Message> {
    const result = await this.messageRepo.update({ id }, { ...patch, status: "completed" });
    if (!result.affected) {
      throw new BadRequestException("回答已生成，但保存失败");
    }

    return (await this.messageRepo.findOne({ where: { id } }))!;
  }

  async displayMessages(conversationId: number): Promise<Message[]> {
    return this.messageRepo.find({
      where: { conversationId },
      order: { createdAt: "ASC" }
    });
  }

  /**
   * 拼上下文。ragContext 是检索结果拼成的「参考资料」，追加到 system prompt 后面。
   * 注意：参考资料也占 token 预算，所以裁剪历史时要先把它扣掉，
   * 否则检索内容会把最近几轮对话挤没，用户追问「那第二条呢」时模型就失忆了。
   */
  buildContext(history: Message[], ragContext?: string): ChatCompletionMessageParam[] {
    const basePrompt = this.configService.get<string>("AI_SYSTEM_PROMPT") ?? "你是一个严谨的中文技术助手，回答要准确、简洁，代码用 markdown 代码块包裹。";
    const systemPrompt = ragContext ? `${basePrompt}\n\n${ragContext}` : basePrompt;

    const ragCost = ragContext ? ragContext.length : 0;
    const picked = this.trimByBuildget(history, Math.max(CONTEXT_TOKEN_BUDGET - ragCost, 1500));

    return [
      { role: "system", content: systemPrompt },
      ...picked.map<ChatCompletionMessageParam>((m) => ({
        role: m.role,
        content: m.content
      })),
    ];
  }

  /**
   * 把召回结果拼成参考资料文本。
   * 编号 [n] 一定要和 sources 事件里的下标一致，前端才能把角标对上出处。
   *
   * 空召回也必须给约束，不能返回 undefined——实测过：不给任何说明时，
   * 用户问「公司年会报销吗」，模型会直接编出「列入职工福利费、凭合规发票报销」这种
   * 听起来像公司制度的内容。这是 RAG 里最危险的一类错误（幻觉比查不到更糟）。
   */
  buildRagContext(hits: RagHit[]): string {
    if (!hits.length) {
      return [
        "【参考资料】本次知识库检索未命中任何内容。",
        "回答要求：",
        "1. 如果这个问题属于公司制度、规范、流程、报销、权限等范围内的事，第一句必须明确写「知识库中未找到相关内容」，",
        "   并且**禁止**编造任何具体条款、金额、比例、审批人、流程步骤——宁可只说没查到。",
        "2. 如果是与公司制度无关的闲聊或通用问题，正常回答，但不要让人误以为这是公司规定。",
      ].join("\n");
    }

    const blocks = hits.map((hit, index) => {
      const file = fileNameOf(hit);
      // 位置 = 章节路径 + 段号。只有段号时用户回查原文等于大海捞针，
      // 几百段的 PDF 里「第 137 段」没人找得到，但「报销标准 / 住宿费」一眼就能翻到
      const where = hit.headingPath
        ? `${hit.headingPath} · 第 ${hit.chunkIndex + 1} 段`
        : `第 ${hit.chunkIndex + 1} 段`;

      return `[${index + 1}] 文件：${file} ｜ 位置：${where}\n${stripTitlePrefix(hit.content, hit.title)}`;
    });

    return [
      "【参考资料】以下内容由知识库检索得到，可能不完整：",
      ...blocks,
      "回答要求：",
      "1. 优先依据参考资料作答，引用处标注 [编号]（如 [1]），一个编号只对应上面的一份资料。",
      "2. 需要指明出处时写清文件名和章节（如「《差旅报销管理规范》报销标准 / 住宿费」），方便用户回查原文。",
      "3. 资料里没有的信息要明确说明「资料中未提及」，不要编造。",
    ].join("\n\n");
  }

  /** 从最新的往前累加，超预算就停；最后再翻回正序 */
  private trimByBuildget(history: Message[], budget = CONTEXT_TOKEN_BUDGET): Message[] {
    const picked: Message[] = [];
    let used = 0;

    for (let i = history.length - 1; i >= 0; i --) {
      const cost = history[i].totalTokens;
      if (used + cost > budget) break;
      used += cost;
      picked.unshift(history[i]);
    }

    return picked;
  }

  /** 供 controller 判断错误类型用，避免 controller 直接依赖 openai 包 */
  isUserAbort(error: unknown, signal: AbortSignal): boolean {
    return signal.aborted || error instanceof APIUserAbortError;
  }

  async stream(messages: ChatCompletionMessageParam[], signal: AbortSignal) {
    return this.client.chat.completions.create({
      model: this.configService.get("AI_MODEL") ?? "deepseek-flash",
      messages,
      stream: true,
      stream_options: { include_usage: true },
      temperature: 0.7,
    }, { signal });
  }

  async deleteConversation(ids: number[], userId: number) {
    if (!ids.length) throw new BadRequestException("没有指定要删除的会话");

    // 先查出「确实属于这个用户」的会话，再动消息。
    // 直接按 ids 删消息会出大问题：传别人的会话 id 进来，删掉的是别人的消息内容。
    const owned = await this.conversationRepo.find({
      where: { id: In(ids), userId },
      select: { id: true },
    });
    const ownedIds = owned.map((item) => Number(item.id));

    if (!ownedIds.length) {
      throw new BadRequestException("删除会话失败：会话不存在或无权操作");
    }

    // 消息必须跟着一起删，两个原因：
    // ① conversation 表上没有外键级联，只删会话会留下一堆孤儿消息，越积越多；
    // ② /ai/messages/:conversationId 不校验会话是否存在，孤儿消息能被直接读出来。
    // 先删消息再删会话：万一中间失败，留下的是一条空会话（用户看到「没有消息」），
    // 而不是「会话没了但消息还在」这种更糟的状态。
    await this.messageRepo.delete({ conversationId: In(ownedIds) });

    const result = await this.conversationRepo.delete({ id: In(ownedIds), userId });
    const deletedCount = result.affected ?? 0;

    if (deletedCount !== ids.length) {
      throw new BadRequestException(`批量删除部分成功: 请求 ${ids.length} 条，实际删除 ${deletedCount} 条`);
    }

    return { deletedCount };
  }
}