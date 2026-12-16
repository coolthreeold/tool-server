// src/utils/file-text.util.ts
import { isUtf8 } from "node:buffer";
import { extname } from "node:path";

import { BadRequestException } from "@nestjs/common";
import type { SourceType } from "../modules/rag/rag.entity.ts";

/** 扩展名 → sourceType。没列在这里的一律拒收，别指望「试着解析一下」 */
const EXT_MAP: Record<string, SourceType> = {
  ".md": "md",
  ".markdown": "md",
  ".txt": "txt",
  ".text": "txt",
  ".csv": "txt",
  ".log": "txt",
  ".pdf": "pdf",
  ".docx": "docx",
};

export const SUPPORTED_EXTENSIONS = Object.keys(EXT_MAP);

/**
 * PDF 每页至少要抽出这么多非空白字符，否则判定为「扫描件/纯图 PDF」。
 * 为什么必须校验：扫描版 PDF 能成功导入、向量照算、状态变 ready，
 * 但永远检索不到内容——这种静默失败最难排查，不如在入口拒绝并告诉用户去做 OCR。
 */
const PDF_MIN_CHARS_PER_PAGE = 20;

export interface ExtractedDocument {
  text: string;
  sourceType: SourceType;
  /** 仅 PDF 有值，用来给出「N 页」的反馈 */
  pageCount?: number;
}

export function detectSourceType(filename: string): SourceType | null {
  return EXT_MAP[extname(filename).toLowerCase()] ?? null;
}

/**
 * 修正 multipart 里的中文文件名。
 *
 * multipart 的 filename 字段按 RFC 7578 应该是 UTF-8，但 multer 按 latin1 解码，
 * 「会议室预定规范.md」会变成「ä¼è®®å®¤...」——存进 sourcePath、日志、列表页全是乱码。
 *
 * 判断逻辑：正确解出的中文在 \u4e00 以上，不会落在 \u0080-\u00ff；
 * 只有 latin1 误解 UTF-8 时才会出现这一段字符。所以看到这一段才转码，
 * 已经是正确 UTF-8 的名字原样返回（否则会把好好的中文名转坏）。
 */
export function fixMultipartFilename(filename: string): string {
  if (!/[\u0080-\u00ff]/.test(filename)) return filename;

  const decoded = Buffer.from(filename, "latin1").toString("utf8");
  // 转出来带替换字符说明原本就不是「UTF-8 被当 latin1」，别动它
  return decoded.includes("\ufffd") ? filename : decoded;
}

/**
 * 文本解码。先按 UTF-8 试，不合法再按 GB18030 解。
 *
 * 为什么需要这一步：Windows 上导出的 .txt/.csv 大量是 GBK 编码，
 * 直接 buf.toString("utf8") 会得到一屏「锟斤拷」，而且不会报错——
 * 导入后检索永远命中不了，还不容易发现是编码问题。
 */
export function decodeTextBuffer(buf: Buffer): string {
  if (!buf.length) return "";

  const utf8 = isUtf8(buf);
  if (utf8) return buf.toString("utf8").replace(/^\uFEFF/, "");

  try {
    // gb18030 是 GBK 的超集，能同时解 GBK/GB2312
    return new TextDecoder("gb18030").decode(buf).replace(/^\uFEFF/, "");
  } catch {
    // 极少数情况（Node 没带 full-icu）会不支持该编码，退回 latin1 至少不丢字节
    return buf.toString("latin1");
  }
}

/** 统一换行、去掉 NBSP 和零宽字符：PDF/DOCX 抽出来的文本里特别常见 */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .trim();
}

async function extractPdf(buf: Buffer): Promise<{ text: string; pageCount: number }> {
  // 动态 import：pdfjs 体积大（含 worker），启动时不需要它，用到再加载
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(buf) });

  try {
    const result = await parser.getText();
    const text = normalizeText(result.text ?? "");
    const pageCount = result.pages?.length ?? result.total ?? 0;

    if (!text) {
      throw new BadRequestException(
        "PDF 没有抽取到任何文字，可能是扫描件/纯图片 PDF。请先做 OCR 转成可复制的文本再导入。",
      );
    }

    const charsPerPage = pageCount ? text.replace(/\s/g, "").length / pageCount : Infinity;
    if (charsPerPage < PDF_MIN_CHARS_PER_PAGE) {
      throw new BadRequestException(
        `PDF 平均每页只有 ${charsPerPage.toFixed(0)} 个字符（共 ${pageCount} 页），看起来是扫描件。请先做 OCR 再导入。`,
      );
    }

    return { text, pageCount };
  } finally {
    // 释放 pdfjs 的 worker，不 destroy 会累积内存，批量导入时很明显
    await parser.destroy().catch(() => undefined);
  }
}

async function extractDocx(buf: Buffer): Promise<string> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: buf });
  return normalizeText(value ?? "");
}

/**
 * 统一入口：按扩展名分派解析器，返回可直接送进 splitMarkdown 的文本。
 * 抛出的错误都是 BadRequestException，能直接透给前端看到原因。
 */
export async function extractDocumentText(buf: Buffer, filename: string): Promise<ExtractedDocument> {
  const sourceType = detectSourceType(filename);
  const ext = extname(filename).toLowerCase();

  if (!sourceType) {
    throw new BadRequestException(`不支持的文件类型「${ext || "(无扩展名)"}」，仅支持 ${SUPPORTED_EXTENSIONS.join(" / ")}`);
  }
  if (!buf.length) {
    throw new BadRequestException("文件是空的（0 字节）");
  }

  if (sourceType === "pdf") {
    const { text, pageCount } = await extractPdf(buf);
    return { text, sourceType, pageCount };
  }

  if (sourceType === "docx") {
    const text = await extractDocx(buf);
    if (!text) throw new BadRequestException("DOCX 里没有抽取到文字（可能内容全在图片或表格图形里）");
    return { text, sourceType };
  }

  const text = normalizeText(decodeTextBuffer(buf));
  if (!text) throw new BadRequestException("文件内容为空或只有空白字符");
  return { text, sourceType };
}
