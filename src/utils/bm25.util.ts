// src/utils/bm25.util.ts

/**
 * 中文没有空格，又不值得为了一个 BM25 引一整个分词库（nodejieba 带原生二进制，
 * 部署到 Alpine 还要额外编译）。这里用字符 bigram 当 term：
 *   「手续费」→ ["手续", "续费"]
 * 这是中文信息检索的经典退化方案，召回接近分词，代价是索引更大、精度略低。
 *
 * 英文和数字整段保留（"ERR-1024"、"600"），因为这类 token 恰恰是向量模型
 * 最不敏感、最需要靠字面匹配兜住的东西。
 */
export const tokenize = (text: string): string[] => {
  const normalized = text.toLowerCase();
  const tokens: string[] = [];

  // 英文/数字/下划线/连字符/点：整段保留
  for (const match of normalized.matchAll(/[a-z0-9][a-z0-9._-]*/g)) {
    tokens.push(match[0]);
  }

  // 连续中文：切成 bigram；单字保留自身
  for (const match of normalized.matchAll(/[\u4e00-\u9fa5]+/g)) {
    const run = match[0];
    if (run.length === 1) {
      tokens.push(run);
      continue;
    }
    for (let i = 0; i < run.length - 1; i++) {
      tokens.push(run.slice(i, i + 2));
    }
  }

  return tokens;
};

export interface Bm25DocInput {
  chunkId: number;
  documentId: number;
  content: string;
}

export interface Bm25SearchOptions {
  limit?: number;
  /** 只在这些文档里搜（ACL 预过滤的结果集） */
  allowedDocumentIds?: Set<number> | null;
  /** 命中词 idf 质量的下限（默认取「20% 文档都有的词」的 idf） */
  minIdfMass?: number;
  /** 命中词覆盖率下限（idf 加权，分母只算语料里真实存在的词） */
  minCoverage?: number;
  /** 多常见的词算「泛词」：默认 20%，出现在 20% 以上文档里的词不能单独作为命中证据 */
  commonDfRatio?: number;
}

export interface Bm25Result {
  chunkId: number;
  documentId: number;
  score: number;
  matchedTerms: number;
  coverage: number;
}

const K1 = 1.2;
const B = 0.75;

/**
 * 内存倒排索引。规模按「几千文档、几万 chunk」设计：
 * 每个 chunk 约几十个不同 bigram，倒排表总量在百万级以内，进程内完全放得下。
 */
export class Bm25Index {
  /** term → (chunkId → tf) */
  private readonly postings = new Map<string, Map<number, number>>();
  private readonly lengths = new Map<number, number>();
  private readonly docIds = new Map<number, number>();
  private avgLength = 0;

  get size(): number {
    return this.docIds.size;
  }

  build(docs: Bm25DocInput[]): void {
    this.postings.clear();
    this.lengths.clear();
    this.docIds.clear();

    let totalLength = 0;

    for (const doc of docs) {
      const tokens = tokenize(doc.content);
      this.lengths.set(doc.chunkId, tokens.length);
      this.docIds.set(doc.chunkId, doc.documentId);
      totalLength += tokens.length;

      const tf = new Map<string, number>();
      for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);

      for (const [token, count] of tf) {
        let posting = this.postings.get(token);
        if (!posting) {
          posting = new Map();
          this.postings.set(token, posting);
        }
        posting.set(doc.chunkId, count);
      }
    }

    this.avgLength = this.docIds.size ? totalLength / this.docIds.size : 0;
  }

  /** idf：BM25 标准形式，df 越高的词越不值钱（「公司」几乎每块都有） */
  private idf(documentFrequency: number): number {
    const n = this.docIds.size;
    return Math.log(1 + (n - documentFrequency + 0.5) / (documentFrequency + 0.5));
  }

  search(query: string, options: Bm25SearchOptions = {}): Bm25Result[] {
    const {
      limit = 50,
      allowedDocumentIds = null,
      minCoverage = 0.35,
      commonDfRatio = 0.05,
    } = options;

    if (!this.docIds.size) return [];

    const queryTerms = [...new Set(tokenize(query))];
    if (!queryTerms.length) return [];

    // 只统计语料里真实存在的 query term：查不到的词（停用词、错别字）不该拖累分母，
    // 否则「ERR-1024 是什么意思」会被「是什么/意思」这些不存在的词算成覆盖率 0.2
    const existingTerms = queryTerms.filter((term) => this.postings.has(term));
    if (!existingTerms.length) return [];

    const idfByTerm = new Map(existingTerms.map((term) => [term, this.idf(this.postings.get(term)!.size)]));
    const totalIdf = [...idfByTerm.values()].reduce((sum, value) => sum + value, 0);

    // 命中证据的下限：「20% 文档都有的词」有多稀有，命中就必须至少这么稀有。
    // 用相对值而不是写死常数，换语料规模时不用重调。
    const minIdfMass =
      options.minIdfMass ??
      this.idf(Math.max(1, Math.round(commonDfRatio * this.docIds.size)));

    const scores = new Map<number, { score: number; matchedIdf: number; matchedTerms: number }>();

    for (const term of existingTerms) {
      const posting = this.postings.get(term)!;
      const termIdf = idfByTerm.get(term)!;

      for (const [chunkId, tf] of posting) {
        if (allowedDocumentIds && !allowedDocumentIds.has(this.docIds.get(chunkId)!)) continue;

        const length = this.lengths.get(chunkId) ?? 0;
        const denominator = tf + K1 * (1 - B + (B * length) / (this.avgLength || 1));
        const contribution = (termIdf * (tf * (K1 + 1))) / denominator;

        const entry = scores.get(chunkId);
        if (entry) {
          entry.score += contribution;
          entry.matchedIdf += termIdf;
          entry.matchedTerms += 1;
        } else {
          scores.set(chunkId, { score: contribution, matchedIdf: termIdf, matchedTerms: 1 });
        }
      }
    }

    const results: Bm25Result[] = [];
    for (const [chunkId, entry] of scores) {
      // 两个门槛缺一不可：idf 质量挡住「公司」这种到处都是的词，
      // 覆盖率挡住长句里偶然蒙对一个词
      if (entry.matchedIdf < minIdfMass) continue;

      const coverage = entry.matchedIdf / totalIdf;
      if (coverage < minCoverage) continue;

      results.push({
        chunkId,
        documentId: this.docIds.get(chunkId)!,
        score: entry.score,
        matchedTerms: entry.matchedTerms,
        coverage,
      });
    }

    return results.sort((a, b) => b.score - a.score || a.chunkId - b.chunkId).slice(0, limit);
  }
}

/**
 * Reciprocal Rank Fusion：把两路排名合成一路。
 *
 * 为什么用 RRF 而不是把两边的分加起来：BM25 分数是没有上下界的实数（几十到几百），
 * 余弦是 0~1，直接相加等于让 BM25 单方面决定结果。RRF 只看名次：
 *   score = 1 / (k + rank)
 * 天然免疫量纲问题，也不用给两路调权重。k=60 是原论文的经验值，
 * 作用是压住「第一名通吃」——k 越大，头部差距越平缓。
 */
export const rrfFuse = (lists: number[][], k = 60): Map<number, number> => {
  const fused = new Map<number, number>();

  for (const list of lists) {
    list.forEach((chunkId, index) => {
      fused.set(chunkId, (fused.get(chunkId) ?? 0) + 1 / (k + index + 1));
    });
  }

  return fused;
};

