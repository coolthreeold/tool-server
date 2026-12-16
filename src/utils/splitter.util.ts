export interface TextChunk {
  section: string;
  content: string;
  /** 自身已是完整语义单元，禁止被 mergeTiny 并回邻居块 */
  standalone?: boolean;
}

const MAX_CHARS = 500;
const OVERLAP_CHARS = 100;
const MIN_CHARS = 150;
/**
 * 段落自身长度达到这个值就独立成块，不再和同节的下一段合并。
 *
 * 依据是一次实测：同一节里「发票抬头」和「退票手续费」两句话，合成一块时
 * 退票类问题的得分只有 0.3951（低于 0.45 阈值，召回失败）；按段落拆开后
 * 同一问题升到 0.5945，无关问题仍 ≤0.3552。空行分段本来就是作者在表达
 * 「这是另一个话题」，沿着它切比按字数切更贴近语义边界。
 *
 * 取 30 而不是 60：中文一段 60 字已经是很长的段落，阈值定太高等于没生效
 * （实测中「发票抬头」那段 62 字刚好卡在边界上）。代价是块数变多、检索
 * 需要扫的行更多，属于用空间换准确率。
 */
const MIN_SELF_PARAGRAPH = 30;

const HEADING_GE = /^(#{1,6})\s+(.+?)\s*$/;
const FENCE_RE = /^\s*(```|~~~)/;

const CUSTOM_BOUNDARY = /^(Q\d+[:：]|问题[:：]|第[一二三四五六七八九十]+[章节]|---+\s*$)/;

// src/utils/splitter.util.ts
/**
 * 修复「换行被二次转义」：调用方把 content 拼成 JSON 时多转义一层，真实内容里
 * 全是字面量 \n（反斜杠+n）而不是换行符。整篇会被当成一行，切分直接失效。
 *
 * 只在「完全没有真实换行 + 至少 2 处 \n 字面量」时还原，避免误伤正文里正常
 * 讨论 \n 的文章（那种文档一定有真实换行）。
 */
const unescapeNewlines = (raw: string): string => {
  const hasRealNewline = /[\r\n]/.test(raw);
  const escapedCount = (raw.match(/\\r\\n|\\n/g) ?? []).length;

  if (hasRealNewline || escapedCount < 2) return raw;
  return raw.replace(/\\r\\n|\\n/g, "\n").replace(/\\t/g, "\t");
};

export const splitMarkdown = (raw: string, docTitle: string): TextChunk[] => {
  const source = unescapeNewlines(raw);
  const lines = source.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "").split("\n");
  const chunks: TextChunk[] = [];
  const stack: string[] = [];
  let buffer: string[] = [];
  let inFence = false;

  const flush = () => {
    const body = buffer.join("\n").trim();
    buffer = [];
    if (!body) return;

    const path = stack.filter((t): t is string => Boolean(t));
    // 首个标题常常和文档名同义（H1 = 文档标题），拼进前缀会变成
    // 「差旅报销管理规范 / 差旅报销管理规范 / 报销标准」，重复的 token 会稀释向量
    const detail = path[0] === docTitle ? path.slice(1) : path;
    const prefix = detail.length ? `${docTitle} / ${detail.join(" / ")}` : docTitle;

    for (const piece of packParagraphs(body)) {
      // 【】只包住标题前缀，正文在括号外，否则每块都以 】结尾
      chunks.push({ section: detail.join("/"), content: `【${prefix}】\n${piece.text}`, standalone: piece.standalone });
    }
  };

  for (const line of lines) {
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      buffer.push(line);
      continue;
    }

    if (!inFence) {
      const matched = HEADING_GE.exec(line);

      if (matched) {
        flush();
        const level = matched[1].length;
        const text = matched[2].trim();
        stack.length = Math.max(0, level - 1);
        stack[level - 1] = text;
        continue;
      }
    }

    buffer.push(line);
  }


  flush();

  // 兜底：整篇没有换行（一行流），会被 HEADING_GE 当成 H1 标题整行吞掉，导致 0 块。
  // 有正文就退化成纯文本切分，总比直接 500 强。
  if (!chunks.length) {
    const plain = source.trim();
    const isBareHeading = /^#{1,6}\s+[^\n]*$/.test(plain) && plain.length <= MAX_CHARS;

    if (plain && !isBareHeading) {
      // 行首的 # 已被 docTitle 顶替，去掉避免前缀重复
      const body = plain.replace(/^#{1,6}\s+/, "");
      for (const piece of splitLongBody(body)) {
        chunks.push({ section: "", content: `【${docTitle}】\n${piece}` });
      }
    }
  }

  return mergeTiny(chunks);
}

interface PackedPiece {
  text: string;
  standalone: boolean;
}

/**
 * 段落装箱：空行分段是作者的语义边界，优先沿它切，凑不够长度才合并。
 * 和 splitLongBody 的区别——splitLongBody 只管「别超长」，装到 500 字为止，
 * 会把两个话题硬凑一块；这里一段够长就立刻封块。
 */
export const packParagraphs = (body: string): PackedPiece[] => {
  const paragraphs = body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

  // 单段（没有空行）只能按字数硬切
  if (paragraphs.length <= 1) {
    return splitLongBody(body).map((text) => ({ text, standalone: false }));
  }

  const out: PackedPiece[] = [];
  let current = "";

  const flushCur = () => {
    if (!current) return;
    out.push({ text: current, standalone: current.length >= MIN_SELF_PARAGRAPH });
    current = "";
  };

  for (const p of paragraphs) {
    // 单段就超长：自己先切完，前后文不再掺进来
    if (p.length > MAX_CHARS) {
      flushCur();
      for (const piece of hardSlice(p)) out.push({ text: piece, standalone: true });
      continue;
    }

    const selfContained = p.length >= MIN_SELF_PARAGRAPH;
    const overflow = current.length + p.length + 2 > MAX_CHARS;

    if (current && (overflow || selfContained)) {
      flushCur();
      current = p;
      continue;
    }

    current = current ? `${current}\n\n${p}` : p;
  }

  flushCur();
  return out;
};

export const splitLongBody = (body: string): string[] => {
  if (body.length <= MAX_CHARS) return [body];

  const paragraphs = body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  let current = "";

  for (const p of paragraphs) {
    if (p.length > MAX_CHARS) {
      if (current) {
        out.push(current);
        current = "";
      }

      out.push(...hardSlice(p));
      continue;
    }

    if (current.length + p.length + 2 > MAX_CHARS) {
      out.push(current);
      current = p;
    } else {
      current = current ? `${current}\n\n${p}` : p;
    }
  }

  if (current) out.push(current);
  return out.filter(Boolean);
}

export const hardSlice = (text: string): string[] => {
  const pieces: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + MAX_CHARS, text.length);

    if (end < text.length) {
      const win = text.slice(start, end);

      const cut = Math.max(
        win.lastIndexOf("。"),
        win.lastIndexOf("！"),
        win.lastIndexOf("？"),
        win.lastIndexOf("："),
        win.lastIndexOf("\n"),
      );

      if (cut > MAX_CHARS * 0.5) end = start + cut + 1;
    }

    pieces.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    start = Math.max(end - OVERLAP_CHARS, start + 1);
  }

  return pieces.filter(Boolean);
}

export const mergeTiny = (chunks: TextChunk[]): TextChunk[] => {
  const out: TextChunk[] = [];

  for (const chunk of chunks) {
    const prev = out[out.length - 1];
    const canMerge =
      prev &&
      !prev.standalone &&
      !chunk.standalone &&
      chunk.content.length < MIN_CHARS &&
      prev.section === chunk.section &&
      prev.content.length + chunk.content.length <= MAX_CHARS;

    if (canMerge) prev.content = `${prev.content}\n\n${chunk.content}`;
    else out.push(chunk);
  }

  return out;
}

