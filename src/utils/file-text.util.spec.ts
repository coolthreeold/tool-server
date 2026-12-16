// src/utils/file-text.util.spec.ts
import { describe, expect, it } from "vitest";

import {
  decodeTextBuffer,
  detectSourceType,
  extractDocumentText,
  fixMultipartFilename,
  normalizeText,
  SUPPORTED_EXTENSIONS,
} from "./file-text.util.ts";

/** 造一个 GBK 编码的 buffer：Node 的 TextDecoder 支持 gb18030，但没有 encoder，
 *  所以这里直接手写几个常用汉字的 GBK 字节，够验证「不被误解成 UTF-8」这件事 */
const GBK_SAMPLES: Record<string, number[]> = {
  中: [0xd6, 0xd0],
  文: [0xce, 0xc4],
};

const gbkBuffer = (...chars: string[]) => Buffer.from(chars.flatMap((c) => GBK_SAMPLES[c]));

describe("detectSourceType", () => {
  it("按扩展名识别，大小写不敏感", () => {
    expect(detectSourceType("制度.MD")).toBe("md");
    expect(detectSourceType("a.b.PdF")).toBe("pdf");
    expect(detectSourceType("报告.docx")).toBe("docx");
    expect(detectSourceType("data.txt")).toBe("txt");
  });

  it("没见过的扩展名返回 null（宁可拒收，也不猜着解析）", () => {
    expect(detectSourceType("virus.exe")).toBeNull();
    expect(detectSourceType("无扩展名")).toBeNull();
  });

  it("支持列表包含 docx（上传功能新加的）", () => {
    expect(SUPPORTED_EXTENSIONS).toContain(".docx");
  });
});

describe("decodeTextBuffer", () => {
  it("UTF-8：正常解码，并去掉 BOM", () => {
    const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("差旅报销", "utf8")]);
    expect(decodeTextBuffer(buf)).toBe("差旅报销");
  });

  it("GBK：不报错，也不是「锟斤拷」", () => {
    const text = decodeTextBuffer(gbkBuffer("中", "文"));
    // 关键断言：不能出现替换字符，说明走的是 gb18030 分支而不是硬按 UTF-8 解
    expect(text).toBe("中文");
    expect(text).not.toContain("\ufffd");
  });

  it("空文件返回空串", () => {
    expect(decodeTextBuffer(Buffer.alloc(0))).toBe("");
  });
});

describe("fixMultipartFilename", () => {
  it("把 latin1 误解的 UTF-8 中文名还原回去", () => {
    // 模拟 multer：UTF-8 字节被当成 latin1 解码
    const mojibake = Buffer.from("会议室预定规范.md", "utf8").toString("latin1");
    expect(mojibake).not.toBe("会议室预定规范.md");
    expect(fixMultipartFilename(mojibake)).toBe("会议室预定规范.md");
  });

  it("本来就是正确的中文名：原样返回，别转坏", () => {
    expect(fixMultipartFilename("会议室预定规范.md")).toBe("会议室预定规范.md");
  });

  it("纯 ASCII 名字：不动", () => {
    expect(fixMultipartFilename("policy-v2.txt")).toBe("policy-v2.txt");
  });
});

describe("normalizeText", () => {
  it("统一换行、替换 NBSP、清掉零宽字符", () => {
    expect(normalizeText("第一行\r\n第二行\r第三行")).toBe("第一行\n第二行\n第三行");
    expect(normalizeText("金额\u00a0100元")).toBe("金额 100元");
    expect(normalizeText("不\u200b可见")).toBe("不可见");
  });
});

describe("extractDocumentText", () => {
  it("md：返回文本 + md 类型", async () => {
    const md = "# 规范\n\n## 报销\n\n住宿费每晚 600 元。";
    const result = await extractDocumentText(Buffer.from(md, "utf8"), "规范.md");

    expect(result.sourceType).toBe("md");
    expect(result.text).toContain("住宿费每晚 600 元");
    expect(result.pageCount).toBeUndefined();
  });

  it("不支持的扩展名：直接 BadRequest，别进解析器", async () => {
    await expect(extractDocumentText(Buffer.from("x"), "a.exe")).rejects.toThrow(/不支持的文件类型/);
  });

  it("空文件：报错而不是存一条空文档", async () => {
    await expect(extractDocumentText(Buffer.alloc(0), "a.md")).rejects.toThrow(/0 字节|空/);
  });

  it("只有空白的文件：同样拒绝", async () => {
    await expect(extractDocumentText(Buffer.from("   \n\n\t  "), "a.txt")).rejects.toThrow(/只有空白|为空/);
  });

  it("文件内容不是 PDF 却叫 .pdf：报错信息里能看到解析失败，而不是静默成功", async () => {
    await expect(extractDocumentText(Buffer.from("not a pdf"), "fake.pdf")).rejects.toThrow();
  });
});
