// src/utils/bm25.util.spec.ts
import { describe, expect, it } from "vitest";
import { Bm25Index, rrfFuse, tokenize } from "./bm25.util.ts";

describe("tokenize", () => {
  it("中文切成 bigram", () => {
    expect(tokenize("手续费")).toEqual(["手续", "续费"]);
  });

  it("单字中文保留自身", () => {
    expect(tokenize("钱")).toEqual(["钱"]);
  });

  it("英文数字整体保留并小写", () => {
    expect(tokenize("错误码 ERR-1024 表示超时")).toEqual(["err-1024", "错误", "误码", "表示", "示超", "超时"]);
  });

  it("标点不产生 token", () => {
    expect(tokenize("，。！【】")).toEqual([]);
  });
});

/** 造一份「公司文到处都是、错误码只在一处」的语料，用来验证泛词门槛 */

describe("Bm25Index", () => {
  const createIndex = () => {
    const index = new Bm25Index();
    index.build([
      ...Array.from({ length: 8 }, (_, i) => ({
        chunkId: 100 + i,
        documentId: 100 + i,
        content: `公司规定第 ${i} 条：本公司员工应当遵守公司制度，公司另有规定的按规定执行。`,
      })),
      { chunkId: 1, documentId: 1, content: "错误码 ERR-1024 表示请求超时，请检查上游服务。" },
      { chunkId: 2, documentId: 2, content: "差旅报销标准：一线城市每晚 600 元，其他城市 400 元。" },
    ]);
    return index;
  };

  it("稀有字面 token（错误码）能命中，这是向量做不到的", () => {
    const hits = createIndex().search("ERR-1024 是什么意思");

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].chunkId).toBe(1);
  });

  it("只命中泛词（公司）的块被挡掉", () => {
    const hits = createIndex().search("公司年会在哪办");

    expect(hits).toHaveLength(0);
  });

  it("正常业务问题能命中", () => {
    const hits = createIndex().search("一线城市住宿费标准是多少");

    expect(hits[0].chunkId).toBe(2);
  });

  it("allowedDocumentIds 之外的块不参与", () => {
    const hits = createIndex().search("ERR-1024", { allowedDocumentIds: new Set([2]) });

    expect(hits.every((hit) => hit.documentId === 2)).toBe(true);
  });

  it("空查询返回空", () => {
    expect(createIndex().search("   ")).toEqual([]);
  });

  it("空索引返回空", () => {
    expect(new Bm25Index().search("任何问题")).toEqual([]);
  });

  it("语料里不存在的词不拖累覆盖率", () => {
    // 「吗」这类停用词在语料里没有，不能因为它把 coverage 算成 0
    const hits = createIndex().search("ERR-1024 了吗");

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].coverage).toBeGreaterThan(0.5);
  });
});

describe("rrfFuse", () => {
  it("两路都靠前的块总分最高", () => {
    const fused = rrfFuse([
      [10, 20, 30],
      [20, 40],
    ]);

    const ranked = [...fused.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);

    expect(ranked[0]).toBe(20);
    expect(fused.get(20)!).toBeGreaterThan(fused.get(10)!);
  });

  it("只在一路出现的块也能进结果", () => {
    const fused = rrfFuse([[1], [2]]);

    expect(fused.has(1)).toBe(true);
    expect(fused.has(2)).toBe(true);
  });
});
