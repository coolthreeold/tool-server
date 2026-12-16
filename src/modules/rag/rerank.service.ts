// src/modules/rag/rerank.service.ts
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import OpenAI from "openai";
import { RERANK_MAX_CANDIDATES, RERANK_TIMEOUT } from "../../config/rag.constant.ts";

export interface RerankCandidate {
  chunkId: number;
  content: string;
}

/**
 * 重排（rerank）：融合阶段只保证了「哪些块可能有关系」，重排解决的是「哪块最该排第一」。
 *
 * 为什么不接专门的 cross-encoder 服务：方舟的 /rerank 在这个账号上是 404（模型未开通），
 * VikingDB 的 rerank 要走 HMAC 签名 + 实例，为一个重排引一整套鉴权不划算。
 * 这里用对话模型做「读一遍再打分」，效果弱于真 cross-encoder，但零额外依赖，
 * 且只用非推理模型（见 REWRITE_MODEL 那次的教训）。
 */
@Injectable()
export class RerankService {
  private readonly logger = new Logger(RerankService.name);
  private readonly client: OpenAI | null = null;
  private readonly model: string;

  constructor(private readonly configService: ConfigService) {
    const enabled = (this.configService.get("RERANK_ENABLED") ?? "true") !== "false";
    this.model = this.configService.get("RERANK_MODEL") ?? "deepseek-chat";

    if (enabled) {
      this.client = new OpenAI({
        apiKey: this.configService.get("AI_API_KEY"),
        baseURL: this.configService.get("AI_BASE_URL"),
        timeout: RERANK_TIMEOUT,
        maxRetries: 0,
      });
    }
  }

  get enabled(): boolean {
    return Boolean(this.client);
  }

  /**
   * 返回 chunkId → 相关度（0~10）。任何失败都返回空 Map，调用方保持原顺序。
   */
  async rerank(query: string, candidates: RerankCandidate[]): Promise<Map<number, number>> {
    const scores = new Map<number, number>();
    // 不再因为「只有 1 条候选」就跳过：单条命中恰恰最需要判断真伪
    // （没有名次对比可以兜底，纯 BM25 的噪声命中只会有这一条）。
    if (!this.client || !candidates.length) return scores;

    const picked = candidates.slice(0, RERANK_MAX_CANDIDATES);

    // 只喂正文前 400 字：重排看的是「这段能不能回答问题」，不是全文审核；
    // 截断能把一次重排的输入压在一两千 token 内
    const passages = picked
      .map((item, index) => `[${index + 1}] ${item.content.slice(0, 400).replace(/\n+/g, " ")}`)
      .join("\n");

    try {
      const res = await this.client.chat.completions.create({
        model: this.model,
        temperature: 0,
        max_tokens: 200,
        messages: [
          {
            role: "system",
            content: [
              "你是检索结果重排器。判断每段资料能在多大程度上回答用户问题。",
              "打分范围 0~10：10 = 直接给出答案；5 = 相关但不完整；0 = 完全无关。",
              "只输出一行「序号:分数」用逗号分隔，例如 1:8,2:0,3:5。不要解释，不要换行。",
            ].join("\n"),
          },
          { role: "user", content: `问题：${query}\n\n资料：\n${passages}\n\n打分：` },
        ],
      });

      const text = res.choices[0]?.message?.content ?? "";
      const parsed = this.parse(text, picked);

      for (const [index, score] of parsed) {
        scores.set(picked[index].chunkId, score);
      }

      if (!scores.size) {
        this.logger.warn(`重排返回无法解析，保持原顺序: ${text.slice(0, 80)}`);
      }
      return scores;
    } catch (error) {
      this.logger.warn(`重排失败，保持原顺序: ${String(error)}`);
      return scores;
    }
  }

  /** 「1:8, 2:0」→ Map(下标 → 分数)，非法分数忽略 */
  private parse(text: string, candidates: RerankCandidate[]): Map<number, number> {
    const result = new Map<number, number>();

    for (const match of text.matchAll(/(\d+)\s*[:：]\s*(-?\d+(?:\.\d+)?)/g)) {
      const index = Number(match[1]) - 1;
      const score = Number(match[2]);

      if (!Number.isInteger(index) || index < 0 || index >= candidates.length) continue;
      if (!Number.isFinite(score)) continue;

      result.set(index, Math.min(10, Math.max(0, score)));
    }

    return result;
  }
}
