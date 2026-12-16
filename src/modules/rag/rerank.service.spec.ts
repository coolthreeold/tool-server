// src/modules/rag/rerank.service.spec.ts
import { describe, expect, it } from "vitest";
import { RerankService } from "./rerank.service.ts";

const createService = (reply: string | Error, enabled = true) => {
  const configService = {
    get: (key: string) => {
      if (key === "RERANK_ENABLED") return enabled ? "true" : "false";
      return "x";
    },
  };
  const service = new RerankService(configService as never);

  // 关闭状态下不要塞 client，否则 enabled 会被覆盖成 true，测不到真实分支
  if (enabled) {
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
  }

  return service;
};

const candidates = [
  { chunkId: 11, content: "出差期间若发生退票，手续费按公司规定承担 50%。" },
  { chunkId: 22, content: "ERR-1024 表示上游服务超时。" },
  { chunkId: 33, content: "一线城市住宿标准为每晚 600 元。" },
];

describe("RerankService", () => {
  it("解析「序号:分数」并映射回 chunkId", async () => {
    const service = createService("1:9,2:0,3:5");

    const scores = await service.rerank("退票手续费谁承担", candidates);

    expect(scores.get(11)).toBe(9);
    expect(scores.get(22)).toBe(0);
    expect(scores.get(33)).toBe(5);
  });

  it("容忍中文冒号、空格和多余文字", async () => {
    const service = createService("打分结果： 1：8， 2：1 ，3：4");

    const scores = await service.rerank("q", candidates);

    expect(scores.size).toBe(3);
    expect(scores.get(11)).toBe(8);
  });

  it("越界序号被忽略", async () => {
    const service = createService("1:5,9:10");

    const scores = await service.rerank("q", candidates);

    expect(scores.size).toBe(1);
    expect(scores.get(11)).toBe(5);
  });

  it("分数被夹到 0~10", async () => {
    const service = createService("1:99,2:-5");

    const scores = await service.rerank("q", candidates);

    expect(scores.get(11)).toBe(10);
    expect(scores.get(22)).toBe(0);
  });

  it("模型报错时返回空 Map（调用方保持原顺序）", async () => {
    const service = createService(new Error("timeout"));

    expect((await service.rerank("q", candidates)).size).toBe(0);
  });

  it("输出解析不出分数时返回空 Map", async () => {
    const service = createService("我不知道怎么打分");

    expect((await service.rerank("q", candidates)).size).toBe(0);
  });

  it("只有一个候选时也要打分（单条命中更需要判真伪）", async () => {
    const service = createService("1:9");

    const scores = await service.rerank("q", [candidates[0]]);

    expect(scores.get(11)).toBe(9);
  });

  it("空候选列表不调用模型", async () => {
    const service = createService("1:9");

    expect((await service.rerank("q", [])).size).toBe(0);
  });

  it("RERANK_ENABLED=false 时整体关闭", async () => {
    const service = createService("1:9", false);

    expect(service.enabled).toBe(false);
    expect((await service.rerank("q", candidates)).size).toBe(0);
  });
});
