import { IsString, IsInt, IsOptional, Min } from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";

export class CreateConversationDto {
  @ApiPropertyOptional({ description: "会话标题", default: "新对话" })
  @IsString()
  title: string;

  @ApiProperty({ description: "用户ID" })
  @IsOptional()
  @IsInt()
  userId: number;
}

export class CreateMessageDto {
  @ApiProperty({ description: "会话ID" })
  @IsInt()
  conversationId: number;

  @ApiProperty({ description: "消息内容" })
  @IsString()
  content: string;

  @ApiProperty({ description: "用户输入内容" })
  @IsOptional()
  role: "user" | "assistant" | "system";

  @ApiProperty({ description: "提问消耗 token 数", default: 0, minimum: 0 })
  @Transform(({ value }) => value ?? 0)
  @IsInt()
  @Min(0)
  promptTokens: number;

  @ApiProperty({ description: "回答消耗 token 数", default: 0, minimum: 0 })
  @Transform(({ value }) => value ?? 0)
  @IsInt()
  @Min(0)
  completionTokens: number;

  @ApiProperty({ description: "总消耗 token 数", default: 0, minimum: 0 })
  @Transform(({ value }) => value ?? 0)
  @IsInt()
  @Min(0)
  totalTokens: number;

  @ApiProperty({ description: "状态" })
  @IsOptional()
  status: "aborted" | "completed" | "failed";
}