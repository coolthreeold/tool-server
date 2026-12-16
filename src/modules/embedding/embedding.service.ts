import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EMBEDDING_CACHE_MAX, EMBEDDING_CONCURRENCY, EMBEDDING_DIM, EMBEDDING_MAX_CHARS, EMBEDDING_TIMEOUT } from "../../config/rag.constant.ts";
import { l2Normalize } from '../../utils/vector.util.ts';
import md5 from "md5";

class RetryableError extends Error {};

interface ArkEmbeddingResponse {
  data?: { embedding?: number[] } | Array<{ embedding?: number[] }>;
  usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
};

@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly cache = new Map<string, Float32Array>();
  private totalTokens = 0;

  constructor(private readonly configService: ConfigService) {
    this.model = this.configService.get<string>("EMBEDDING_MODEL") ?? "";
    this.baseUrl = (this.configService.get<string>("EMBEDDING_BASE_URL") ?? "").replace(/\/+$/, "");
    this.apiKey = this.configService.get<string>("EMBEDDING_API_KEY") ?? "";
  }

  get currentModel(): string {
    return this.model;
  }

  get currentDim(): number {
    return EMBEDDING_DIM;
  }

  get usedTokens(): number {
    return this.totalTokens;
  }

  async embedText(text: string): Promise<Float32Array> {
    const [vector] = await this.embedTexts([text]);

    return vector;
  }

  async embedTexts(texts: string[]): Promise<Float32Array[]> {
    const results = new Array<Float32Array>(texts.length);
    const pending: Array<{ index: number; text: string }> = [];

    texts.forEach((raw, index) => {
      const text = raw.trim();

      if (!text) throw new BadGatewayException("待向量化文本不能为空");

      const hit = this.cache.get(this.cacheKey(text));

      if (hit) {
        results[index] = hit;
        return;
      }

      pending.push({ index, text });
    });

    await this.runWithConcurrency(pending, EMBEDDING_CONCURRENCY, async (task) => {
      const vector = await this.requestOne(task.text);
      this.cache.set(this.cacheKey(task.text), vector);
      results[task.index] = vector;
    });

    this.trimCache();
    return results;
  }

  private cacheKey(text: string): string {
    return `${this.model}:${md5(text)}`;
  }

  private async requestOne(text: string): Promise<Float32Array> {
    if (text.length > EMBEDDING_MAX_CHARS) {
      throw new BadGatewayException(`单条文本 ${text.length} 字,超过上限 ${EMBEDDING_MAX_CHARS}，请先切分`);
    }

    let lastError: unknown;

    for (let attempt = 1; attempt <= 3; attempt ++) {
      try {
        return await this.callArk(text);
      } catch (error) {
        lastError = error;
        if (!(error instanceof RetryableError)) break;
        const backoff = 500 * 2 ** (attempt - 1);
        this.logger.warn(`embedding 第 ${attempt} 次失败，${backoff}ms 后重试：${String(error)}`);
        await new Promise(resolve => setTimeout(resolve, backoff));
      }
    }

    throw new BadGatewayException(`向量化失败：${String(lastError)}`);
  }

  private async callArk(text: string): Promise<Float32Array> {
    const response = await fetch(`${this.baseUrl}/embeddings/multimodal`, {
      method: "POST",
      headers: {
        "Content-type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        input: [{ type: "text", text }],
        dimensions: EMBEDDING_DIM,
        encoding_format: "float",
      }),
      signal: AbortSignal.timeout(EMBEDDING_TIMEOUT),
    });

    if (!response.ok) {
      const body = (await response.text()).slice(0, 300);
      if (response.status === 429 || response.status >= 500) {
        throw new RetryableError(`HTTP ${response.status} ${body}`);
      }

      throw new Error(`HTTP ${response.status} ${body}`);
    }

    const json = (await response.json()) as ArkEmbeddingResponse;

    const embedding = Array.isArray(json.data) ? json.data[0]?.embedding : json.data?.embedding;
    if (!embedding?.length) throw new RetryableError("返回体中缺少 embedding 字段");

    if (embedding.length !== EMBEDDING_DIM) {
      throw new Error(`维度不符：期望 ${EMBEDDING_DIM}，实际 ${embedding.length}，检查 dimensions 参数`);
    }

    this.totalTokens += json.usage?.total_tokens ?? 0;
    return l2Normalize(Float32Array.from(embedding));
  }

  private async runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
    let cursor = 0;

    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const current = cursor++;
        await worker(items[current]);
      }
    });

    await Promise.all(runners);
  }

  private trimCache(): void {
    while (this.cache.size > EMBEDDING_CACHE_MAX) {
      const oldest = this.cache.keys().next();

      if (oldest.done) break;

      this.cache.delete(oldest.value);
    }
  }
}
