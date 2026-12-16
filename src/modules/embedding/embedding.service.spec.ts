// src/modules/embedding/embedding.service.spec.ts
import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import { EmbeddingService } from "./embedding.service.ts";
import { EMBEDDING_DIM } from "../../config/rag.constant.ts";
import { dot } from "../../utils/vector.util.ts";

/**
 * 真实调用接口的测试：没有 KEY 就整体跳过，所以 pnpm test 不会联网也不会花钱。
 * 手动跑：
 *   Get-Content ".env.development" | % { if($_ -match '^\s*([A-Za-z_0-9]+)\s*=\s*(.*)$'){ Set-Item -Path ("env:"+$matches[1]) -Value $matches[2].Trim() } }
 *   pnpm vitest run src/modules/embedding/embedding.service.spec.ts
 */
describe.skipIf(!process.env.EMBEDDING_API_KEY)("EmbeddingService（真实调用）", () => {
  const service = new EmbeddingService(new ConfigService(process.env));

  it("返回指定维度、模长为 1 的向量", async () => {
    const vector = await service.embedText("差旅报销的审批流程是什么");

    expect(vector.length).toBe(EMBEDDING_DIM);
    let norm = 0;
    for (const v of vector) norm += v * v;
    expect(Math.sqrt(norm)).toBeCloseTo(1, 3);
  }, 30_000);

  it("语义相近的句子相似度高于无关句子", async () => {
    const query = await service.embedText("出差费用怎么走审批");
    const similar = await service.embedText("差旅报销的流程是怎样的");
    const unrelated = await service.embedText("今天重庆天气如何");

    const scoreSimilar = dot(query, similar);
    const scoreUnrelated = dot(query, unrelated);

    console.log(`相近 ${scoreSimilar.toFixed(4)} vs 无关 ${scoreUnrelated.toFixed(4)}`);
    expect(scoreSimilar).toBeGreaterThan(scoreUnrelated);
  }, 30_000);

  it("重复文本命中缓存，不重复消耗 token", async () => {
    const text = `缓存命中测试-${Date.now()}`;

    await service.embedText(text);
    const usedAfterFirst = service.usedTokens;
    await service.embedText(text);

    expect(service.usedTokens).toBe(usedAfterFirst);
  }, 30_000);
});
