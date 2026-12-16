/** 一次流式问答用到的全部事件名 */
export type SseEventName = "start" | "sources" | "delta" | "done" | "error";

/** 检索命中的出处，前端用来渲染引用角标；index 与正文里的 [n] 一一对应 */
export interface SseSourcesPayload {
  /** 改写后的检索词；与用户原话一致时不下发 */
  query?: string;
  sources: Array<{
    index: number;
    documentId: number;
    title: string;
    /** 源文件名（不含目录）；正文导入的文档为 null，前端退回显示 title */
    fileName?: string | null;
    /** 章节路径，如「报销标准 / 住宿费」；给角标 tooltip 用 */
    headingPath?: string;
    chunkIndex: number;
    /** 余弦相似度；纯 BM25 命中时为 0，看 matchType 区分 */
    score: number;
    matchType?: "vector" | "bm25" | "both";
    /** 重排分 0~10；未开启重排或只有 1 条候选时为 null */
    rerankScore?: number | null;
  }>;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/** 建流成功后立即下发：告诉前端用户消息已落库，并给出本次回答的临时 id */
export interface SseStartPayload {
  conversationId: number;
  /** 服务端落库的用户消息 id，前端用它替换乐观插入的临时消息 */
  userMessageId: number;
  /** 本次回答的临时 id（此时 assistant 消息还没落库，所以还没有真实 id） */
  replyId: string;
}

/** 增量文本。前端直接拼接到当前回答末尾 */
export interface SseDeltaPayload {
  content: string;
}

/** 正常结束：此时 assistant 消息已落库，messageId 是真实数据库 id */
export interface SseDonePayload {
  messageId: number;
  usage: TokenUsage;
}

export interface SseErrorPayload {
  /** MODEL_ERROR | PERSIST_FAILED | ABORTED */
  code: SseErrorCode;
  message: string;
}

export type SseErrorCode = "MODEL_ERROR" | "PERSIST_FAILED" | "ABORTED";

/** 前端要传的东西，只有两个字段 */
export interface StreamRequestBody {
  conversationId: number;
  content: string;
}

/** 心跳是 SSE 注释行 `: ping`，不会作为事件到达，所以没有对应 payload */
export const SSE_HEARTBEAT_INTERVAL = 15_000;
