// src/modules/rag/rag.service.spec.ts
import { Test, TestingModule } from "@nestjs/testing";
import { getRepositoryToken } from "@nestjs/typeorm";
import { beforeEach, describe, expect, it } from "vitest";

import { RagService } from "./rag.service.ts";
import { RagChunk, RagDocument, RagDocumentRole } from "./rag.entity.ts";
import { User } from "../user/user.entity.ts";
import { EmbeddingService } from "../embedding/embedding.service.ts";
import { RerankService } from "./rerank.service.ts";
import { RagStorageService } from "./rag-storage.service.ts";

/**
 * 这里只验证依赖注入能装配起来。
 * 真正有意义的逻辑测试（切分、检索打分）分别放在
 * splitter.util.spec.ts 和 embedding.service.spec.ts 里，
 * 因为那些不需要数据库、不需要网络，跑得快也稳定。
 */
describe("RagService（装配）", () => {
  let service: RagService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RagService,
        { provide: getRepositoryToken(RagDocument), useValue: {} },
        { provide: getRepositoryToken(RagChunk), useValue: {} },
        { provide: getRepositoryToken(RagDocumentRole), useValue: {} },
        { provide: getRepositoryToken(User), useValue: {} },
        {
          provide: EmbeddingService,
          useValue: {
            currentModel: "test-model",
            currentDim: 1024,
            usedTokens: 0,
            embedText: async () => new Float32Array(1024),
            embedTexts: async (texts: string[]) => texts.map(() => new Float32Array(1024)),
          },
        },
        {
          provide: RerankService,
          useValue: {
            enabled: false,
            rerank: async () => new Map<number, number>(),
          },
        },
        // 删文档时要连带删原文件，这里给个假的就行
        {
          provide: RagStorageService,
          useValue: {
            save: async () => "ab/hash/file.md",
            remove: async () => true,
            resolveInRoot: () => null,
          },
        },
      ],
    }).compile();

    service = module.get<RagService>(RagService);
  });

  it("能被装配出来", () => {
    expect(service).toBeDefined();
  });

  it("空问题直接返回空数组，不打数据库也不调接口", async () => {
    const hits = await service.retrieve("   ", { userId: 1, username: "u", isSuperAdmin: true, permissions: [] });
    expect(hits).toEqual([]);
  });
});
