import { Conversation } from "./ai.entity.ts";
import {  } from "typeorm";
import { ApiProperty } from "@nestjs/swagger";
import { Message } from "./ai.entity.ts";


export class ResponseConversationDto {
  @ApiProperty({ description: "主键"})
  id: number;

  @ApiProperty({ description: "用户ID" })
  userId: number;

  @ApiProperty({ description: "会话标题"})
  title: string;

  @ApiProperty({ description: "创建时间" })
  createdAt: Date;

  @ApiProperty({ description: "修改时间" })
  updatedAt: Date;

  static from(entity: Conversation): ResponseConversationDto {
    const dto = new ResponseConversationDto();
    dto.id = entity.id;
    dto.userId = entity.userId;
    dto.title = entity.title;
    dto.createdAt = entity.createdAt;
    dto.updatedAt = entity.updatedAt;

    return dto;
  }
}

export class ResponseMessageDto {
  @ApiProperty({ description: "主键"})
  id: number;

  @ApiProperty({ description: "会话ID" })
  conversationId: number;

  @ApiProperty({ description: "角色" })
  role: "user" | "assistant" | "system";

  @ApiProperty({ description: "消息内容" })
  content: string;

  @ApiProperty({ description: "提问消耗 token 数量" })
  promptTokens: number;

  @ApiProperty({ description: "回答消耗 token 数量" })
  completionTokens: number;

  @ApiProperty({ description: "总消耗 token 数量" })
  totalTokens: number;

  @ApiProperty({ description: "状态" })
  status: Message["status"];

  static from(entity: Message): ResponseMessageDto {
    const dto = new ResponseMessageDto();
    dto.id = entity.id;
    dto.conversationId = entity.conversationId;
    dto.role = entity.role;
    dto.content = entity.content;
    dto.promptTokens = entity.promptTokens;
    dto.completionTokens = entity.completionTokens;
    dto.totalTokens = entity.totalTokens;
    dto.status = entity.status;

    return dto;
  }
}