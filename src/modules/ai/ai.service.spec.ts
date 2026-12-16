// src/modules/ai/ai.service.spec.ts
import { describe, expect, it } from "vitest";

import { AiService } from "./ai.service.ts";
import type { RagHit } from "../rag/rag.service.ts";

/**
 * buildRagContext 是纯函数，不需要 DI 容器。
 * 构造器只有 3 个依赖，configService 要给假 key/url——
 * 否则 OpenAI SDK 在构造时就会因为缺少 apiKey 抛错。
 */
const fakeConfig = {
  get: (key: string) =>
    ({ AI_API_KEY: "test-key", AI_BASE_URL: "http://127.0.0.1:1/v1", AI_MODEL: "test-model" })[key],
};
const service = new AiService({} as never, {} as never, fakeConfig as never);

const hit = (over: Partial<RagHit> = {}): RagHit => ({
  chunkId: 1,
  documentId: 1,
  title: "差旅报销管理规范",
  chunkIndex: 8,
  headingPath: "报销标准 / 住宿费",
  sourcePath: "8f/8f845252faccf554368d01ba8a464967/差旅报销管理规范.md",
  fusedScore: 0.03,
  score: 0.59,
  bm25Score: 11,
  rerankScore: 10,
  matchType: "both",
  // 真实 chunk 的 content 开头带切分器加的「【标题 / 章节】」前缀，这里也照实造
  content: "【差旅报销管理规范 / 报销标准 / 住宿费】\n一线城市（北京、上海、广州、深圳）标准为每晚 600 元。",
  ...over,
});

describe("AiService.buildRagContext", () => {
  it("有命中时：编号从 1 开始，且标出文件名与文件内位置", () => {
    const text = service.buildRagContext([hit(), hit({ chunkIndex: 2, title: "系统故障码手册", headingPath: "故障码 / E1024", sourcePath: "1a/1a2b/系统故障码手册.pdf" })]);

    expect(text).toContain("[1] 文件：差旅报销管理规范.md ｜ 位置：报销标准 / 住宿费 · 第 9 段");
    expect(text).toContain("[2] 文件：系统故障码手册.pdf ｜ 位置：故障码 / E1024 · 第 3 段");
    expect(text).toContain("一线城市");
  });

  it("来源前缀不再重复：正文里的【标题 / 章节】会被剥掉，位置只在头部说一次", () => {
    const text = service.buildRagContext([hit()]);

    expect(text).not.toContain("【差旅报销管理规范 / 报销标准 / 住宿费】");
    // 正文那一行应该只剩内容本身（前缀连同行尾换行一起被剥掉）
    const bodyLine = text.split("\n").find((line) => line.includes("一线城市"));
    expect(bodyLine).toBe("一线城市（北京、上海、广州、深圳）标准为每晚 600 元。");
  });

  it("没有源文件（正文导入）时退回文档标题；没有章节时只给段号", () => {
    const text = service.buildRagContext([hit({ sourcePath: null, headingPath: "" })]);

    expect(text).toContain("[1] 文件：《差旅报销管理规范》 ｜ 位置：第 9 段");
  });

  it("正文自己以【】开头且不是本文档标题时，不能被误剥", () => {
    const text = service.buildRagContext([hit({ content: "【备注】以下金额含税。\n合计 600 元。" })]);

    expect(text).toContain("【备注】以下金额含税。");
  });

  it("空召回：必须返回禁止编造的约束，而不是 undefined", () => {
    const text = service.buildRagContext([]);

    // 这个断言背后有个真 bug：早期返回 undefined，模型没有任何约束，
    // 用户问「公司年会报销吗」时它直接编了「列入职工福利费、凭合规发票报销」。
    expect(text).toBeTruthy();
    expect(text).toContain("未命中");
    expect(text).toContain("禁止");
    expect(text).toContain("知识库中未找到相关内容");
  });

  it("空召回：明确区分「公司制度问题」和「闲聊」，闲聊不能被一刀切拒答", () => {
    const text = service.buildRagContext([]);
    expect(text).toContain("闲聊");
  });
});
