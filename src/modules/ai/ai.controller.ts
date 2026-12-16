import { Controller, Post, Body, Req, Res, Get, Param, ParseIntPipe, BadGatewayException, Delete, NotFoundException, Logger, ValidationPipe, UsePipes, BadRequestException } from '@nestjs/common';
import type { Request ,Response } from "express";
import { AiService, type AiMessageParam } from './ai.service.ts';
import { RagService } from "../rag/rag.service.ts";
import { QueryRewriteService } from "../rag/query-rewrite.service.ts";
import { RAG_TOP_K } from "../../config/rag.constant.ts";
import { CreateConversationDto, CreateMessageDto } from "./ai-create.dto.ts";
import { commonResult } from '../../utils/index.ts';
import { CompletionUsage } from 'openai/resources';
import { DeleteConversationDto } from './ai-delete.dto.ts';
import { CurrentUser } from '../user/currne-user.decorator.ts';
import type { JwtUser } from '../../types/jwt-user.js';
import { StreamDto, RegenerateDto } from "./system.dto.ts";
// src/modules/ai/ai.controller.ts
import { PERMISSION_CODE_CONST } from "../../config/abac.constant.ts";
import { RequiredPermission } from "../permission/permission.decorator.ts";
import type { Message } from "./ai.entity.ts";
import {
  TokenUsage,
  SseErrorCode,
  SseDeltaPayload,
  SseErrorPayload,
  SseDonePayload,
  SseStartPayload,
  SseSourcesPayload,
} from "./ai.protocol.ts";

type FinalStatus = "completed" | "aborted" | "failed";

/**
 * 类级挂 AI_VIEW：只要能看到 AI 菜单，就能读会话列表和消息历史。
 *
 * 花钱的接口（提问、重新生成、新建会话）在方法上覆盖成 AI_CHAT——
 * PermissionGuard 用 getAllAndOverride，方法上的标记优先于类上的，
 * 所以这里不是"两个都要"，而是"读要 VIEW，写要 CHAT"。
 */
@Controller("ai")
@RequiredPermission(PERMISSION_CODE_CONST.AI_VIEW)
export class AiController {
  private readonly logger = new Logger(AiController.name);

  constructor(
    private readonly aiService: AiService,
    private readonly ragService: RagService,
    private readonly queryRewriteService: QueryRewriteService,
  ) {}

  @Post("stream")
  @RequiredPermission(PERMISSION_CODE_CONST.AI_CHAT)
  async stream(@Body() dto: StreamDto, @Req() req: Request, @Res() res: Response) {
    const userId = req.user?.userId;
    const conversation = await this.aiService.findConversation(dto.conversationId, userId!);
    if (!conversation) {
      throw new NotFoundException("会话不存在");
    }

    const userMessage = await this.aiService.createMessage({
      conversationId: conversation.id,
      role: "user",
      content: dto.content,
      status: "completed",
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    });

    const history = await this.aiService.historyMessages(conversation.id);

    await this.pipeAnswer(res, {
      conversationId: conversation.id,
      userMessageId: userMessage.id,
      history,
      question: dto.content,
      user: req.user,
    });
  }

  /**
   * 重新生成：不新建用户消息，拿「目标回答之前」的上下文再答一次，成功后原地覆盖那条回答。
   *
   * 为什么不复用 /stream 加个参数：/stream 的语义是「新增一轮对话」，
   * 它必然 createMessage(user)。重生成要的是「替换上一轮的结果」，
   * 两者落库行为相反（一个 insert、一个 update），混在一个接口里
   * 只会让后面的人分不清 isRegenerate 分支到底改了什么。
   *
   * 这里挂局部 ValidationPipe：全局没注册，不挂的话 messageId 传 "abc"
   * 会直接进 SQL 变成 WHERE id = 'abc'。
   */
  @Post("regenerate")
  @RequiredPermission(PERMISSION_CODE_CONST.AI_CHAT)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async regenerate(@Body() dto: RegenerateDto, @Req() req: Request, @Res() res: Response) {
    const userId = req.user?.userId;
    const target = await this.aiService.findRegenerateTarget(dto.messageId, dto.conversationId, userId!);
    if (!target) {
      throw new NotFoundException("要重新生成的消息不存在");
    }

    // 目标回答之前的历史：后面的消息一律不要，
    // 否则重生成中间某条回答时，模型会看见「自己后来又说了什么」，答案会被未来污染
    const history = await this.aiService.historyBefore(dto.conversationId, dto.messageId);

    // 历史末尾必须是一条用户提问，否则没有「问题」可以重答
    const lastUser = [...history].reverse().find((m) => m.role === "user");
    if (!lastUser) {
      throw new BadRequestException("找不到对应的提问，无法重新生成");
    }

    await this.pipeAnswer(res, {
      conversationId: dto.conversationId,
      userMessageId: lastUser.id,
      history,
      question: lastUser.content,
      user: req.user,
      // 有值表示走「覆盖」而不是「新增」，落库策略全在 pipeAnswer 里统一处理
      replaceMessageId: dto.messageId,
    });
  }

  /**
   * 一次「检索 → 拼上下文 → 流式吐字 → 落库」的完整管道，/stream 和 /regenerate 共用。
   * 抽出来是为了两件事只有一份实现：SSE 帧格式、以及「中断/失败时怎么落库」这种边界。
   * 之前这两处各写一遍时，最容易出现的就是「一个接口 aborted 落库、另一个不落」。
   */
  private async pipeAnswer(
    res: Response,
    opts: {
      conversationId: number;
      /** 本轮对应的用户提问 id（重新生成时是已存在的那条） */
      userMessageId: number;
      /** 已包含本轮提问的历史 */
      history: Message[];
      /** 本轮问题原文，用于查询改写和检索 */
      question: string;
      user?: JwtUser;
      /** 有值 = 重新生成，成功后原地覆盖这条记录 */
      replaceMessageId?: number;
    },
  ): Promise<void> {
    // 检索失败不能把整条回答搞挂：降级成「没有参考资料」继续聊
    let hits: Awaited<ReturnType<RagService["retrieve"]>> = [];
    // 短问题/指代型追问先改写成完整问题再检索，否则「手续费多少」这种查不到东西
    let searchQuery = opts.question;
    if (opts.user) {
      try {
        searchQuery = await this.queryRewriteService.rewrite(opts.question, opts.history);
      } catch (error) {
        this.logger.warn(`查询改写失败，用原问题检索: ${String(error)}`);
      }

      try {
        hits = await this.ragService.retrieve(searchQuery, opts.user, RAG_TOP_K);
      } catch (error) {
        this.logger.warn(`RAG 检索失败，降级为纯对话: ${String(error)}`);
      }
    }

    const messages = this.aiService.buildContext(opts.history, this.aiService.buildRagContext(hits));

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const write = <T>(event: string, data: T) => {
      if (res.writableEnded) return
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    };

    const replyId = `reply-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    write<SseStartPayload>("start", {
      conversationId: opts.conversationId,
      userMessageId: opts.userMessageId,
      replyId,
    });

    // 在正文之前先把出处推给前端，让引用角标能立即渲染
    if (hits.length) {
      write<SseSourcesPayload>("sources", {
        // 改写过的检索词回传一份，前端能看出「手续费多少」被补成了什么
        ...(searchQuery !== opts.question ? { query: searchQuery } : {}),
        sources: hits.map((hit, index) => ({
          index: index + 1,
          documentId: hit.documentId,
          title: hit.title,
          // 文件名与章节路径：前端角标 hover 时能直接说清「哪个文件的哪一节」，
          // 否则用户只看到「第 137 段」根本回查不到原文
          fileName: hit.sourcePath?.split("/").pop() ?? null,
          headingPath: hit.headingPath,
          chunkIndex: hit.chunkIndex,
          score: Number(hit.score.toFixed(4)),
          matchType: hit.matchType,
          rerankScore: hit.rerankScore ?? null,
        })),
      });
    }

    const ac = new AbortController();
    const onClose = () => {
      // 正常结束时 close 也会触发，所以必须判 writableEnded
      if (!res.writableEnded) ac.abort();
    };
    res.on("close", onClose);
    res.on("error", onClose);

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(": ping\n\n");
    }, 15_000);

    let fullAnswer = "";
    let usage: TokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    let status: FinalStatus = "completed";

    try {
      const stream = await this.aiService.stream(messages, ac.signal);

      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content;

        if (delta) {
          fullAnswer += delta;
          write<SseDeltaPayload>("delta", { content: delta });
        }

        if (chunk.usage) {
          usage = {
            promptTokens: chunk.usage.prompt_tokens,
            completionTokens: chunk.usage.completion_tokens,
            totalTokens: chunk.usage.total_tokens
          };
        }
      }
    } catch (error) {
      if (this.aiService.isUserAbort(error, ac.signal)) {
        status = "aborted";
      } else {
        status = "failed";
        write<SseErrorPayload>("error", {
          code: "MODEL_ERROR",
          // 重新生成失败时要说清「原回答还在」，否则用户会以为回答被烧了
          message: opts.replaceMessageId ? "重新生成失败，已保留原回答" : "生成失败，请重试",
        });
      }
    } finally {
      clearInterval(heartbeat);
      res.off("close", onClose);
      res.off("error", onClose);

      try {
        if (opts.replaceMessageId) {
          /**
           * 重新生成：**只有完整成功才覆盖**。
           * aborted / failed 一律不落库——旧回答是完整可用的，
           * 用半句话把它换掉是净损失，前端那边也会把界面回滚到旧内容。
           * 空字符串同样不算成功：模型偶发返回空 delta 时，
           * 覆盖会把一条好回答变成空白消息，这比报错更难排查。
           */
          if (status === "completed" && fullAnswer.trim()) {
            const saved = await this.aiService.replaceMessage(opts.replaceMessageId, { content: fullAnswer, ...usage });
            write<SseDonePayload>("done", { messageId: saved.id, usage });
          } else if (status === "aborted") {
            write<SseErrorPayload>("error", {
              code: "ABORTED" as SseErrorCode,
              message: "生成已中断，已保留原回答",
            });
          }
          // status === "failed"：上面的 error 帧已经发过，不再重复
        } else {
          const saved = await this.aiService.createMessage({
            conversationId: opts.conversationId,
            role: "assistant",
            content: fullAnswer,
            status,
            ...usage,
          });

          if (status === "completed") {
            write<SseDonePayload>("done", { messageId: saved.id, usage });
          } else if (status === "aborted") {
            write<SseErrorPayload>("error", {
              code: "ABORTED" as SseErrorCode,
              message: "生成已中断",
            });
          }
        }
      } catch (error) {
        write<SseErrorPayload>("error", {
          code: "PERSIST_FAILED",
          message: "回答已生成，但保存失败"
        });
      }

      if (!res.writableEnded) res.send();
    }
  }

  // 创建会话
  @Post("createConversation")
  @RequiredPermission(PERMISSION_CODE_CONST.AI_CHAT)
  async createConversation(@Body() body: CreateConversationDto) {
    const conversation = await this.aiService.createConversation(body);

    return commonResult(200, "创建会话成功", conversation);
  }

  @Get("getConversationHistory/:userId")
  async getConversation(@Param("userId", ParseIntPipe) userId: number) {
    const conversations = await this.aiService.getConversations(userId);

    return commonResult(200, "获取会话成功", conversations);
  }

  @Post("updateConversation")
  @RequiredPermission(PERMISSION_CODE_CONST.AI_CHAT)
  async updateConversation(@Body() body: { id: number, title: string}) {
    const conversation = await this.aiService.updateConversation(body);

    return commonResult(200, "更新会话成功", conversation);
  }

  @Post("createMessage")
  @RequiredPermission(PERMISSION_CODE_CONST.AI_CHAT)
  async createMessage(@Body() body: CreateMessageDto) {
    const message = await this.aiService.createMessage(body);

    return commonResult(200, "创建消息成功", message);
  }

  @Post("conversation/batchDelete")
  @RequiredPermission(PERMISSION_CODE_CONST.AI_CHAT)
  async deleteConversation(@Body() dto: DeleteConversationDto, @CurrentUser() user: JwtUser) {
    const isDelete = await this.aiService.deleteConversation(dto.ids, user.userId);

    return commonResult(200, "删除会话成功", isDelete);
  }

  @Get("messages/:conversationId")
  async getMessages(@Param("conversationId", ParseIntPipe) conversationId: number) {
    const historys = await this.aiService.historyMessages(conversationId);

    return commonResult(200, "历史消息查询成功", historys);
  }
}
