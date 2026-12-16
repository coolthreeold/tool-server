// src/modules/rag/rag.module.ts
import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { RagChunk, RagDocument, RagDocumentRole } from "./rag.entity.ts";
import { User } from "../user/user.entity.ts";
import { EmbeddingModule } from "../embedding/embedding.module.ts";
import { RagService } from "./rag.service.ts";
import { QueryRewriteService } from "./query-rewrite.service.ts";
import { RerankService } from "./rerank.service.ts";
import { RagEvalService } from "./rag-eval.service.ts";
import { RagStorageService } from "./rag-storage.service.ts";
import { RagController } from "./rag.controller.ts";

@Module({
  imports: [
    // User 也要注册：检索时要用它回查角色（JWT 里只有权限码，没有角色）
    TypeOrmModule.forFeature([RagDocument, RagChunk, RagDocumentRole, User]),
    // EmbeddingService 由 EmbeddingModule 提供，别在这里重复 provide，否则会造出两个实例
    // （两个实例 = 两份向量缓存 = 缓存命中率减半）
    EmbeddingModule,
  ],
  controllers: [RagController],
  providers: [RagService, QueryRewriteService, RerankService, RagEvalService, RagStorageService],
  // RagService 给 AiModule 用；EmbeddingModule 顺带导出，其他地方要用向量能力直接拿
  exports: [
    RagService,
    QueryRewriteService,
    RerankService,
    RagEvalService,
    RagStorageService,
    EmbeddingModule,
    TypeOrmModule,
  ],
})
export class RagModule {}
