// src/modules/rag/query-rewrite.service.spec.ts
import { describe, expect, it } from "vitest";
import { QueryRewriteService, type RewriteTurn } from "./query-rewrite.service.ts";

/** 造一个不连真实模型的实例：ConfigService 和 client 都替身 */
const createService = (reply: string | Error = "出差退票的手续费由谁承担") => {
  const configService = { get: (key: string) => (key === "AI_MODEL" ? "test-model" : "x") };
  const service = new QueryRewriteService(configService as never);

  (service as unknown as { client: unknown }).client = {
    chat: {
      completions: {
        create: async () => {
          if (reply instanceof Error) throw reply;
          return { choices: [{ message: { content: reply } }] };
        },
      },
    },
  };

  return service;
};

const history: RewriteTurn[] = [
  { role: "user", content: "出差退票的手续费谁承担" },
  { role: "assistant", content: "公司承担 50%。[1]" },
];

describe("QueryRewriteService.needsRewrite", () => {
  const service = createService();

  it("短问题需要改写", () => {
    expect(service.needsRewrite("手续费多少", history)).toBe(true);
  });

  it("带指代的句子需要改写", () => {
    expect(service.needsRewrite("那这个流程要几天才能到账", history)).toBe(true);
  });

  it("完整的长问题不改写", () => {
    expect(service.needsRewrite("一线城市住酒店一晚能报销多少钱", history)).toBe(false);
  });

  it("没有历史时不改写（没有上文可补）", () => {
    expect(service.needsRewrite("手续费多少", [])).toBe(false);
  });

  it("空问题不改写", () => {
    expect(service.needsRewrite("   ", history)).toBe(false);
  });
});

describe("QueryRewriteService.rewrite", () => {
  it("返回模型给出的改写结果", async () => {
    const service = createService("出差退票的手续费由谁承担");

    expect(await service.rewrite("手续费多少", history)).toBe("出差退票的手续费由谁承担");
  });

  it("模型多嘴带引号或前缀时清理干净", async () => {
    const service = createService("「改写后的问题：出差退票的手续费由谁承担」");

    expect(await service.rewrite("手续费多少", history)).toBe("出差退票的手续费由谁承担");
  });

  it("模型调用失败时降级为原问题", async () => {
    const service = createService(new Error("timeout"));

    expect(await service.rewrite("手续费多少", history)).toBe("手续费多少");
  });

  it("模型返回空内容时降级为原问题", async () => {
    const service = createService("   ");

    expect(await service.rewrite("手续费多少", history)).toBe("手续费多少");
  });

  it("不需要改写时不调用模型", async () => {
    const service = createService("不应该被用到");

    expect(await service.rewrite("一线城市住酒店一晚能报销多少钱", history)).toBe(
      "一线城市住酒店一晚能报销多少钱",
    );
  });
});
