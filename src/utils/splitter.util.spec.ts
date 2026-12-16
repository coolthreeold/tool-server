// src/utils/splitter.util.spec.ts
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { hardSlice, mergeTiny, splitMarkdown } from "./splitter.util.ts";

describe("splitMarkdown", () => {
  it("按标题栈拼出完整路径前缀", () => {
    const md = ["# 操作手册", "## 报销", "### 审批流程", "先提交申请，再由主管审批。"].join("\n");

    const chunks = splitMarkdown(md, "财务制度");

    expect(chunks).toHaveLength(1);
    expect(chunks[0].section).toBe("操作手册/报销/审批流程");
    expect(chunks[0].content.startsWith("【财务制度 / 操作手册 / 报销 / 审批流程】")).toBe(true);
    expect(chunks[0].content.endsWith("】")).toBe(false);
  });

  it("代码块里的 ## 不被当成标题", () => {
    const md = ["## 示例", "看下面的写法：", "```md", "## 这是示例里的标题", "```", "结束。"].join("\n");

    const chunks = splitMarkdown(md, "文档");

    expect(chunks).toHaveLength(1);
    expect(chunks[0].content).toContain("## 这是示例里的标题");
  });

  it("同级标题切换时清掉更深的层级", () => {
    const md = ["# 章", "## 节A", "### 子节", "内容一。", "## 节B", "内容二。"].join("\n");

    const chunks = splitMarkdown(md, "文档");

    expect(chunks.map((c) => c.section)).toEqual(["章/节A/子节", "章/节B"]);
  });

  it("超长段落被切开，且每块不超过上限太多", () => {
    const md = "## 长文" + "\n\n" + "这是一句用来测试切分行为的句子。".repeat(200);

    const chunks = splitMarkdown(md, "文档");

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      // 800 正文 + 标题前缀，留 50 字余量
      expect(chunk.content.length).toBeLessThanOrEqual(850);
    }
  });

  it("空内容返回空数组", () => {
    expect(splitMarkdown("", "文档")).toEqual([]);
    expect(splitMarkdown("   \n\n  ", "文档")).toEqual([]);
  });

  it("只有标题没有正文时返回空数组（调用方据此报错）", () => {
    expect(splitMarkdown("# 只有标题", "文档")).toEqual([]);
  });

  it("换行被二次转义（字面量 \\n）时自动还原", () => {
    const escaped = ["# 文档", "## 节A", "第一段内容。", "## 节B", "第二段内容。"].join("\\n");

    const chunks = splitMarkdown(escaped, "文档");

    expect(chunks.map((c) => c.section)).toEqual(["节A", "节B"]);
  });

  it("单行超长正文退化为纯文本切分，不返回空", () => {
    const oneLine = "# 标题" + "这是一句没有换行的正文。".repeat(120);

    const chunks = splitMarkdown(oneLine, "文档");

    expect(chunks.length).toBeGreaterThan(1);
    // 行首 # 已被 docTitle 顶替，不应再出现在块里
    expect(chunks[0].content.startsWith("【文档】")).toBe(true);
    expect(chunks[0].content).not.toContain("# 标题");
  });

  it("同一节里两个够长的段落各自成块（不被话题稀释）", () => {
    const md = [
      "## 常见问题",
      "发票抬头必须是公司全称，个人抬头的发票不予报销。跨年度的费用必须在次年一月底前提交，逾期不再受理。",
      "出差期间若发生退票，需提供退票凭证，手续费按公司规定承担一半。",
    ].join("\n\n");

    const chunks = splitMarkdown(md, "文档");

    expect(chunks).toHaveLength(2);
    expect(chunks[0].content).toContain("发票抬头");
    expect(chunks[1].content).toContain("退票");
  });

  it("短段落仍会合并，避免碎成一句一块", () => {
    const md = ["## 节", "第一句很短。", "第二句也很短。", "第三句同样短。"].join("\n\n");

    const chunks = splitMarkdown(md, "文档");

    expect(chunks).toHaveLength(1);
  });
});

describe("hardSlice", () => {
  it("相邻切片之间有 100 字重叠", () => {
    const text = "测试句子。".repeat(300);

    const pieces = hardSlice(text);

    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces[0].slice(-100)).toBe(pieces[1].slice(0, 100));
  });
});

describe("mergeTiny", () => {
  it("同章节的短碎片并入上一块", () => {
    const merged = mergeTiny([
      { section: "a", content: "x".repeat(100) },
      { section: "a", content: "y".repeat(30) },
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0].content).toContain("y");
  });

  it("不同章节不合并", () => {
    const merged = mergeTiny([
      { section: "a", content: "x".repeat(100) },
      { section: "b", content: "y".repeat(30) },
    ]);

    expect(merged).toHaveLength(2);
  });
});

/**
 * 真实文档体检：默认跳过。
 * 用法：$env:RAG_DOC="D:\docs\xxx.md"; pnpm vitest run src/utils/splitter.util.spec.ts
 */
describe.skipIf(!process.env.RAG_DOC)("真实文档体检", () => {
  it("输出块数、长度分布与抽样", () => {
    const path = process.env.RAG_DOC as string;
    const md = readFileSync(resolve(path), "utf-8");

    const chunks = splitMarkdown(md, "体检文档");
    const lengths = chunks.map((c) => c.content.length).sort((a, b) => a - b);

    console.log("\n===== 切分体检 =====");
    console.log(`原文 ${md.length} 字 → ${chunks.length} 块`);
    console.log(`最短 ${lengths[0]} / 中位 ${lengths[Math.floor(lengths.length / 2)]} / 最长 ${lengths[lengths.length - 1]}`);
    console.log(`平均 ${Math.round(lengths.reduce((s, v) => s + v, 0) / lengths.length)} 字/块`);
    console.log("\n----- 前 3 块预览 -----");
    chunks.slice(0, 3).forEach((c, i) => {
      console.log(`\n[${i}] section=${c.section || "(根)"} len=${c.content.length}`);
      console.log(c.content.slice(0, 120).replace(/\n/g, "\\n"));
    });
    console.log("\n===== end =====\n");

    expect(chunks.length).toBeGreaterThan(0);
    for (const chunk of chunks) {
      expect(chunk.content.startsWith("【")).toBe(true);
    }
  });
});
