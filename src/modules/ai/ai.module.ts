// src/modules/ai/ai.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiController } from './ai.controller.ts';
import { Conversation, Message } from "./ai.entity.ts";
import { AiService } from "./ai.service.ts";
import { RagModule } from "../rag/rag.module.ts";

@Module({
  // 注入 RagModule 才能拿到 RagService，问答时先检索再把结果拼进上下文
  imports: [TypeOrmModule.forFeature([Conversation, Message]), RagModule],
  controllers: [AiController],
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}
