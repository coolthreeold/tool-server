// src/modules/rag/rag-eval.service.ts
import { Injectable, Logger } from "@nestjs/common";

import { RagService, type RagHit } from "./rag.service.ts";
import { RAG_MIN_SCORE, RAG_TOP_K } from "../../config/rag.constant.ts";
import type { JwtUser } from "../../types/jwt-user.d.ts";

/**
 * 一条评估用例。
 * keywords 是「答案必须出现在同一个 chunk 里」的字面片段，不用标 chunkId——
 * 切分策略一变，chunkId 就全错位了，评估集会变成一次性用品。
 */
export interface EvalCase {
  question: string;
  /** 命中判定：返回的块里必须全部包含这些片段 */
  keywords?: string[];
  /** 负样本：语料里没有答案，期望返回 0 条 */
  expectNone?: boolean;
}

/** 单条用例的结果 */
export interface EvalCaseResult {
  question: string;
  expectNone: boolean;
  hitCount: number;
  topScore: number;
  topTitle: string | null;
  topChunkIndex: number | null;
  matched: boolean;
  /** 第一个正确命中排第几（1 起）；没命中为 null */
  rank: number | null;
}

export interface EvalSummary {
  total: number;
  passed: number;
  /** 准确率 = 判定正确的用例 / 总数 */
  accuracy: number;
  positives: number;
  positivesHit: number;
  /** 正样本召回率：该查到的查到了几条 */
  recall: number;
  negatives: number;
  negativesClean: number;
  /** 负样本拒答率：该空的时候有没有乱返回 */
  rejectRate: number;
  failed: EvalCaseResult[];
}

export interface ScanRow {
  threshold: number;
  tp: number;
  fn: number;
  tn: number;
  fp: number;
  recall: number;
  precision: number;
  accuracy: number;
  f1: number;
}

export interface ScanResult {
  topK: number;
  recommended: number;
  rows: ScanRow[];
}

@Injectable()
export class RagEvalService {
  private readonly logger = new Logger(RagEvalService.name);

  constructor(private readonly ragService: RagService) {}

  /** 一个块算不算「答对了这道题」 */
  private isMatch(hits: RagHit[], evalCase: EvalCase): { matched: boolean; rank: number | null } {
    if (evalCase.expectNone) {
      return { matched: hits.length === 0, rank: null };
    }
    const keywords = evalCase.keywords ?? [];
    if (!keywords.length) return { matched: false, rank: null };

    // keywords 之间是「与」：多个关键词都落在同一块，才算这块能回答问题
    const index = hits.findIndex((hit) => keywords.every((kw) => hit.content.includes(kw)));
    return { matched: index >= 0, rank: index >= 0 ? index + 1 : null };
  }

  /** 按线上真实配置（含阈值、混合检索、重排）跑一遍评估集 */
  async runCases(cases: EvalCase[], user: JwtUser, topK: number = RAG_TOP_K) {
    const results: EvalCaseResult[] = [];

    for (const evalCase of cases) {
      const hits = await this.ragService.retrieve(evalCase.question, user, topK);
      const { matched, rank } = this.isMatch(hits, evalCase);
      results.push({
        question: evalCase.question,
        expectNone: Boolean(evalCase.expectNone),
        hitCount: hits.length,
        topScore: Number((hits[0]?.score ?? 0).toFixed(4)),
        topTitle: hits[0]?.title ?? null,
        topChunkIndex: hits[0]?.chunkIndex ?? null,
        matched,
        rank,
      });
    }

    return { results, summary: this.summarize(results) };
  }

  private summarize(results: EvalCaseResult[]): EvalSummary {
    const positives = results.filter((r) => !r.expectNone);
    const negatives = results.filter((r) => r.expectNone);
    const positivesHit = positives.filter((r) => r.matched).length;
    const negativesClean = negatives.filter((r) => r.matched).length;

    return {
      total: results.length,
      passed: results.filter((r) => r.matched).length,
      accuracy: results.length ? Number((results.filter((r) => r.matched).length / results.length).toFixed(4)) : 0,
      positives: positives.length,
      positivesHit,
      recall: positives.length ? Number((positivesHit / positives.length).toFixed(4)) : 0,
      negatives: negatives.length,
      negativesClean,
      rejectRate: negatives.length ? Number((negativesClean / negatives.length).toFixed(4)) : 0,
      failed: results.filter((r) => !r.matched),
    };
  }

  /**
   * 阈值扫描。
   *
   * 关键点：**用 minScore=0 取原始候选，再在内存里按阈值反复过滤**，而不是真去改常量重启服务。
   * 一次扫描 = 20 次 embedding 调用，而不是 20 × 9 次。
   *
   * 过滤规则必须和线上一致：向量分达到阈值，或者 BM25 有命中（BM25 不参与余弦阈值判断）。
   * 只按 score 过滤会把「纯 BM25 命中」的块误杀，扫出来的阈值会偏高。
   */
  async scanThreshold(
    cases: EvalCase[],
    user: JwtUser,
    opts: { from?: number; to?: number; step?: number; topK?: number } = {},
  ): Promise<ScanResult> {
    const from = opts.from ?? 0.3;
    const to = opts.to ?? 0.65;
    const step = opts.step ?? 0.05;
    const topK = opts.topK ?? RAG_TOP_K;

    // 一次取够（topK 放大到 10），后面只在前 topK 里判命中
    const candidates: Array<{ evalCase: EvalCase; hits: RagHit[] }> = [];
    for (const evalCase of cases) {
      const hits = await this.ragService.retrieve(evalCase.question, user, 10, {
        minScore: 0,
        rerank: false,
        candidateLimit: 50,
      });
      candidates.push({ evalCase, hits });
    }

    const rows: ScanRow[] = [];
    for (let t = from; t <= to + 1e-9; t += step) {
      const threshold = Number(t.toFixed(2));
      let tp = 0;
      let fn = 0;
      let tn = 0;
      let fp = 0;

      for (const { evalCase, hits } of candidates) {
        const kept = hits
          .filter((hit) => hit.score >= threshold || hit.bm25Score > 0)
          .slice(0, topK);
        const { matched } = this.isMatch(kept, evalCase);

        if (evalCase.expectNone) {
          if (kept.length === 0) tn++;
          else fp++;
        } else if (matched) {
          tp++;
        } else {
          fn++;
        }
      }

      const recall = tp + fn ? tp / (tp + fn) : 0;
      const precision = tp + fp ? tp / (tp + fp) : 0;
      const accuracy = tp + tn + fn + fp ? (tp + tn) / (tp + tn + fn + fp) : 0;
      const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;

      rows.push({
        threshold,
        tp,
        fn,
        tn,
        fp,
        recall: Number(recall.toFixed(4)),
        precision: Number(precision.toFixed(4)),
        accuracy: Number(accuracy.toFixed(4)),
        f1: Number(f1.toFixed(4)),
      });
    }

    // 推荐阈值：F1 最高；并列时取更靠右（更严格）的那个，宁可少召回也别灌噪声
    let best = rows[0];
    for (const row of rows) {
      if (row.f1 > best.f1 || (row.f1 === best.f1 && row.threshold > best.threshold)) best = row;
    }

    this.logger.log(`阈值扫描完成：推荐 ${best.threshold}（F1 ${best.f1}）`);
    return { topK, recommended: best.threshold, rows };
  }

  /** 给文档用：把扫描结果渲染成 markdown 表，省得手抄 */
  toMarkdown(scan: ScanResult, current: number = RAG_MIN_SCORE): string {
    const lines = [
      "| 阈值 | TP | FN | TN | FP | 召回率 | 精确率 | 准确率 | F1 |",
      "|---|---|---|---|---|---|---|---|---|",
    ];
    for (const row of scan.rows) {
      const mark = row.threshold === scan.recommended ? " ⭐" : row.threshold === current ? " ←当前" : "";
      lines.push(
        `| ${row.threshold}${mark} | ${row.tp} | ${row.fn} | ${row.tn} | ${row.fp} | ${row.recall} | ${row.precision} | ${row.accuracy} | ${row.f1} |`,
      );
    }
    return lines.join("\n");
  }
}
