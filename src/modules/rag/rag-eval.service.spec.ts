// src/modules/rag/rag-eval.service.spec.ts
import { describe, expect, it, vi } from "vitest";

import { RagEvalService, type EvalCase } from "./rag-eval.service.ts";
import type { RagHit } from "./rag.service.ts";

/** 只造评估用得到的字段，其余给默认值 */
const hit = (chunkId: number, content: string, score: number, bm25Score = 0): RagHit => ({
  chunkId,
  documentId: 1,
  title: "测试文档",
  chunkIndex: chunkId,
  headingPath: "",
  sourcePath: null,
  fusedScore: 1 / chunkId,
  score,
  bm25Score,
  rerankScore: null,
  matchType: bm25Score && score ? "both" : bm25Score ? "bm25" : "vector",
  content,
});

/** 用桩替换 RagService.retrieve：按问题返回预设命中 */
const makeService = (byQuestion: Record<string, RagHit[]>) => {
  const retrieve = vi.fn(async (query: string) => byQuestion[query] ?? []);
  const service = new RagEvalService({ retrieve } as never);
  return { service, retrieve };
};

describe("RagEvalService", () => {
  it("关键词全在同一块才算命中，并给出名次", () => {
    const { service } = makeService({
      报销单提交后要经过哪些环节: [hit(1, "【审批流程】员工提交报销单后，依次经过直属主管审批、出纳打款", 0.6)],
    });

    return service
      .runCases([{ question: "报销单提交后要经过哪些环节", keywords: ["直属主管", "出纳"] }], {
        userId: 1,
        isSuperAdmin: true,
      } as never)
      .then(({ results, summary }) => {
        expect(results[0].matched).toBe(true);
        expect(results[0].rank).toBe(1);
        expect(summary.recall).toBe(1);
      });
  });

  it("关键词分散在两个块里不算命中（说明切分把知识切断了）", async () => {
    const { service } = makeService({
      退票手续费谁承担: [hit(1, "退票需提供凭证", 0.6), hit(2, "手续费按 50% 承担", 0.5)],
    });

    const { results } = await service.runCases(
      [{ question: "退票手续费谁承担", keywords: ["退票", "50%"] }],
      { userId: 1, isSuperAdmin: true } as never,
    );

    expect(results[0].matched).toBe(false);
    expect(results[0].rank).toBeNull();
    // 仍然能看出「错在哪」：命中了哪块、分数多少
    expect(results[0].topChunkIndex).toBe(1);
    expect(results[0].hitCount).toBe(2);
  });

  it("负样本：返回了内容就算失败", async () => {
    const { service } = makeService({
      今天天气怎么样: [hit(1, "本规范适用于公司全体正式员工", 0.5)],
    });

    const { summary } = await service.runCases([{ question: "今天天气怎么样", expectNone: true }], {
      userId: 1,
      isSuperAdmin: true,
    } as never);

    expect(summary.rejectRate).toBe(0);
    expect(summary.failed).toHaveLength(1);
  });

  it("阈值扫描：向量分被阈值挡掉，但 BM25 命中的块仍然保留（和线上一致）", async () => {
    const cases: EvalCase[] = [
      { question: "正样本", keywords: ["答案"] },
      { question: "负样本", expectNone: true },
    ];
    const { service } = makeService({
      // 正样本：0.5 勉强够，0.6 的阈值会挡掉，但 bm25 能救回来
      正样本: [hit(1, "这里是答案", 0.5, 3.2)],
      // 负样本：分数刚好落在 0.5 附近，阈值一变结论就变
      负样本: [hit(2, "完全无关的内容", 0.52)],
    });

    const scan = await service.scanThreshold(cases, { userId: 1, isSuperAdmin: true } as never, {
      from: 0.4,
      to: 0.6,
      step: 0.1,
      topK: 5,
    });

    const at04 = scan.rows.find((row) => row.threshold === 0.4)!;
    const at06 = scan.rows.find((row) => row.threshold === 0.6)!;

    // 0.4：正样本靠向量命中，负样本 0.52 也放过了 → TP 1 / FP 1
    expect(at04.tp).toBe(1);
    expect(at04.fp).toBe(1);

    // 0.6：负样本被挡掉（TN），正样本靠 bm25 存活（TP）
    expect(at06.tp).toBe(1);
    expect(at06.tn).toBe(1);
    expect(at06.accuracy).toBe(1);
    expect(scan.recommended).toBe(0.6);
  });

  it("扫描结果能直接渲染成 markdown 表", async () => {
    const { service } = makeService({ q: [hit(1, "答案", 0.6)] });
    const scan = await service.scanThreshold([{ question: "q", keywords: ["答案"] }], {
      userId: 1,
      isSuperAdmin: true,
    } as never, { from: 0.6, to: 0.6, step: 0.1 });

    const md = service.toMarkdown(scan, 0.45);
    expect(md).toContain("| 阈值 | TP | FN | TN | FP |");
    expect(md).toContain("| 0.6 ⭐");
  });
});
