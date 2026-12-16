// src/modules/ai/ai.controller.spec.ts
import { Test, TestingModule } from "@nestjs/testing";
import { beforeEach, describe, expect, it } from "vitest";
import { AiController } from "./ai.controller.ts";
import { AiService } from "./ai.service.ts";
import { RagService } from "../rag/rag.service.ts";
import { QueryRewriteService } from "../rag/query-rewrite.service.ts";

describe("AiController", () => {
  let controller: AiController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AiController],
      providers: [
        { provide: AiService, useValue: {} },
        { provide: RagService, useValue: {} },
        { provide: QueryRewriteService, useValue: {} },
      ],
    }).compile();

    controller = module.get<AiController>(AiController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });
});
