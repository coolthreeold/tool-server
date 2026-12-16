// src/modules/rag/query-rewrite.service.ts
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import OpenAI from "openai";
import { REWRITE_HISTORY_TURNS, REWRITE_MAX_LEN, REWRITE_TIMEOUT } from "../../config/rag.constant.ts";

export interface RewriteTurn {
  role: "user" | "assistant" | "system";
  content: string;
}

/**
 * 指代词 / 语境依赖词：出现在句子里就说明这句话离不开上文。
 * 不写「这」「那」这种单字——「这个流程要几天」确实依赖上文，但「这里可以报销吗」
 * 也能独立成句，单字误判率太高，宁可漏判（漏判只是少改写一次，不会出错）。
 */
const ANAPHORA_RE = /(它|他|她|这个|那个|这些|那些|该|上述|以上|前面|刚才|之前|前者|后者|还|呢)/;

/**
 * 查询改写：把「手续费多少」这类省略主语的追问，结合对话历史补全成可独立检索的问题。
 *
 * 为什么不让 LLM 每轮都改写：一次改写是一次完整 chat 调用，几百毫秒 + token 钱。
 * 90% 的提问本身是完整的，先用规则筛掉，只对真正有指代的句子花这次调用。
 */
@Injectable()
export class QueryRewriteService {
  private readonly logger = new Logger(QueryRewriteService.name);
  private readonly client: OpenAI;

  constructor(private readonly configService: ConfigService) {
    this.client = new OpenAI({
      apiKey: this.configService.get("AI_API_KEY"),
      baseURL: this.configService.get("AI_BASE_URL"),
      timeout: REWRITE_TIMEOUT,
      maxRetries: 0, // 改写失败就走原问题，重试只会拖慢首字节
    });
  }

  /**
   * 纯规则判断要不要改写，零成本。
   * 没有历史时没必要改写——没有上文可补，改了也是原句。
   */
  needsRewrite(question: string, history: RewriteTurn[]): boolean {
    const q = question.trim();
    if (!q) return false;

    const hasHistory = history.some((item) => item.role === "user" && item.content.trim());
    if (!hasHistory) return false;

    if (q.length <= REWRITE_MAX_LEN) return true;
    return ANAPHORA_RE.test(q);
  }

  /**
   * 返回用于检索的 query。任何异常都回退成原问题——改写是增强，不是前置依赖。
   */
  async rewrite(question: string, history: RewriteTurn[] = []): Promise<string> {
    const original = question.trim();
    if (!this.needsRewrite(original, history)) return original;

    const context = history
      .filter((item) => item.role !== "system")
      .slice(-REWRITE_HISTORY_TURNS)
      .map((item) => `${item.role === "user" ? "用户" : "助手"}：${item.content.slice(0, 200)}`)
      .join("\n");

    try {
      const res = await this.client.chat.completions.create({
        // 别用对话主模型：deepseek-v4-pro 是推理模型，一段改写要 5.7s（推理过程吃掉
        // max_tokens，还得给到 1024 才能不截断），首字节比它慢更致命。deepseek-chat
        // 同样任务只要 413ms，输出还更干净。
        model: this.configService.get("REWRITE_MODEL") ?? "deepseek-chat",
        temperature: 0,
        max_tokens: 120,
        messages: [
          {
            role: "system",
            content: [
              "你是检索查询改写器。用户在多轮对话里提问，可能省略主语或使用指代。",
              "请结合对话历史，把它改写成一句能独立用于知识库检索的完整问题。",
              "",
              "规则：",
              "1. 只输出改写后的问题，不要解释、不要引号、不要「改写为：」这类前缀",
              "2. 不添加历史中不存在的信息；历史里查不到就只补全语法，不要编造事实",
              "3. 原问题已经完整独立时，原样返回",
              "4. 不超过 50 字",
            ].join("\n"),
          },
          {
            role: "user",
            content: `对话历史：\n${context || "（无）"}\n\n本次问题：${original}\n\n改写后的问题：`,
          },
        ],
      });

      const message = res.choices[0]?.message as { content?: string; reasoning_content?: string } | undefined;
      // 推理模型的正文在 reasoning_content 里，content 可能是空的：这种模型不适合做
      // 低延迟改写，直接降级用原问题，别拿推理片段去检索（检索词会变成一段思考过程）
      const rewritten = this.clean(message?.content ?? "");
      if (!rewritten) {
        if (message?.reasoning_content) {
          this.logger.warn("改写模型返回了空正文（疑似推理模型），改用原问题，建议把 REWRITE_MODEL 换成非推理模型");
        }
        return original;
      }

      this.logger.log(`查询改写：「${original}」→「${rewritten}」`);
      return rewritten;
    } catch (error) {
      this.logger.warn(`查询改写失败，用原问题检索: ${String(error)}`);
      return original;
    }
  }

  /** 模型偶尔会带引号、换行或「改写：」前缀，这里统一剥掉 */
  private clean(text: string): string {
    let out = text.trim();

    // 引号和前缀会互相遮挡（「改写后的问题：xxx」），剥一轮剥不干净，循环两次
    for (let i = 0; i < 2; i++) {
      out = out
        .replace(/^["'“”「『]+|["'“”」』]+$/g, "")
        .replace(/^(改写后的问题|改写后|改写|问题)\s*[:：]\s*/g, "")
        .trim();
    }

    return out.replace(/\s+/g, " ").trim();
  }
}
