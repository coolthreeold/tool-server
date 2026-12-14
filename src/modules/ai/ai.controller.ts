import { Controller, Post, Body, Req, Res, Get, Param, ParseIntPipe, BadGatewayException, Delete, NotFoundException } from '@nestjs/common';
import type { Request ,Response } from "express";
import { AiService, type AiMessageParam } from './ai.service.ts';
import { CreateConversationDto, CreateMessageDto } from "./ai-create.dto.ts";
import { commonResult } from '../../utils/index.ts';
import { CompletionUsage } from 'openai/resources';
import { DeleteConversationDto } from './ai-delete.dto.ts';
import { CurrentUser } from '../user/currne-user.decorator.ts';
import type { JwtUser } from '../../types/jwt-user.js';
import { StreamDto } from "./system.dto.ts";
import {
  TokenUsage,
  SseErrorCode,
  SseDeltaPayload,
  SseErrorPayload,
  SseDonePayload,
  SseStartPayload,
} from "./ai.protocol.ts";

type FinalStatus = "completed" | "aborted" | "failed";

@Controller("ai")
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post("stream")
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
    const messages = this.aiService.buildContext(history);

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
      conversationId: conversation.id,
      userMessageId: userMessage.id,
      replyId,
    });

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
        const err = error as Error;
        write<SseErrorPayload>("error", { code: "MODEL_ERROR", message: "生成失败，请重试" });
      }
    } finally {
      clearInterval(heartbeat);
      res.off("close", onClose);
      res.off("error", onClose);

      try {
        const saved = await this.aiService.createMessage({
          conversationId: conversation.id,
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
      } catch (error) {
        const err = error as Error;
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
  async updateConversation(@Body() body: { id: number, title: string}) {
    const conversation = await this.aiService.updateConversation(body);

    return commonResult(200, "更新会话成功", conversation);
  }

  @Get("getMessageHistory/:conversationId")
  async getMessageHistory(@Param("conversationId", ParseIntPipe) conversationId: number) {
    const messages = await this.aiService.getMessageHistory(conversationId);

    return commonResult(200, "查询消息历史成功", messages);
  }

  @Post("createMessage")
  async createMessage(@Body() body: CreateMessageDto) {
    const message = await this.aiService.createMessage(body);

    return commonResult(200, "创建消息成功", message);
  }

  @Post("conversation/batchDelete")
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
