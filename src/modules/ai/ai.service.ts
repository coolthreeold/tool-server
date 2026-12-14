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

export interface AiMessageParam {
  role: "user" | "assistant" | "system";
  content: string;
}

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

  async getMessageHistory(conversationId: number, limit = 20) {
    const rows = await this.messageRepo.find({
      where: { conversationId },
      order: { id: "DESC" },
      take: limit,
    });

    return rows.reverse();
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

  async getMessage(id: number) {
    const message = await this.messageRepo.findOne({ where: { id }});
    if (!message) {
      throw new BadRequestException("消息不存在");
    }

    return ResponseMessageDto.from(message);
  }

  async getMessages(id: number, role: AiMessageParam["role"]) {
    const messages = await this.messageRepo.find({ where: { id, role }});

    return messages;
  }

  historyMessages(conversationId: number): Promise<Message[]> {
    return this.messageRepo.find({
      where: { conversationId, status: "completed" },
      order: { createdAt: "ASC" }
    });
  }

  async displayMessages(conversationId: number): Promise<Message[]> {
    return this.messageRepo.find({
      where: { conversationId },
      order: { createdAt: "ASC" }
    });
  }

  buildContext(history: Message[]): ChatCompletionMessageParam[] {
    const systemPrompt = this.configService.get<string>("AI_SYSTEM_PROMPT") ?? "你是一个严谨的中文技术助手，回答要准确、简洁，代码用 markdown 代码块包裹。";

    const picked = this.trimByBuildget(history);

    return [
      { role: "system", content: systemPrompt },
      ...picked.map<ChatCompletionMessageParam>((m) => ({
        role: m.role,
        content: m.content
      })),
    ];
  }

  /** 从最新的往前累加，超预算就停；最后再翻回正序 */
  private trimByBuildget(history: Message[]): Message[] {
    const picked: Message[] = [];
    let used = 0;

    for (let i = history.length - 1; i >= 0; i --) {
      const cost = history[i].totalTokens;
      if (used + cost > CONTEXT_TOKEN_BUDGET) break;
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
    const result = await this.conversationRepo.delete({ id: In(ids), userId });
    const deletedCount = result.affected ?? 0;

    if (deletedCount === 0) {
      throw new BadRequestException("删除会话失败：会话不存在或无权操作");
    }

    if (deletedCount !== ids.length) {
      // throw new BadRequestException("删除会话失败");
      throw new BadRequestException(`批量删除部分成功: 请求 ${ids.length} 条，实际删除 ${deletedCount} 条`);
    }

    return { deletedCount };
  }
}