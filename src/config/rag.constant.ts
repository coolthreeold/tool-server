/** 向量维度：模型默认 2048，主动降到 1024，存储和内存都减半 */
export const EMBEDDING_DIM = 1024;

/** 单请求超时(ms) */
export const EMBEDDING_TIMEOUT = 20_000;

/** 并发上限：模型 RPM 15000，本地瓶颈在内存和网络，5~10 足够 */
export const EMBEDDING_CONCURRENCY = 5;

/** 单条文本字符上限，超过就拦下来，不让服务端静默截断 */
export const EMBEDDING_MAX_CHARS = 2000;

/** 进程内向量缓存条数上限（1024 维 × 4B × 2000 ≈ 8MB） */
export const EMBEDDING_CACHE_MAX = 2000;

/** 检索默认返回条数 */
export const RAG_TOP_K = 5;

/**
 * 相似度阈值：低于它的召回结果直接丢弃。
 * 实测参考（同模型 1024 维、归一化点积）：语义相近句 0.72，完全无关句 0.32。
 * 0.32 是无意义句子之间的「底噪」，不是 0，所以阈值不能凭感觉定在 0.3 以下。
 * 当前值只是占位，必须用真实 chunk 的分数分布重新校准（chunk 比句子长，分数整体会更低）。
 */
export const RAG_MIN_SCORE = 0.45;

/**
 * 查询改写触发条件：问题长度不超过这个值，视为「省略了主语」，需要结合上文补全。
 * 实测「手续费多少」（5 字）对正确 chunk 只有 0.3662，补全成「出差退票的手续费谁承担」后能过阈值。
 */
export const REWRITE_MAX_LEN = 8;

/** 改写时最多回看多少条历史消息（user/assistant 混计） */
export const REWRITE_HISTORY_TURNS = 6;

/** 改写超时(ms)：改写是锦上添花，超时就直接用原问题检索，不能拖慢首字节 */
export const REWRITE_TIMEOUT = 5_000;

/** 每一路（向量 / BM25）在融合前各取多少条候选 */
export const RAG_CANDIDATE_LIMIT = 50;

/**
 * RRF 平滑常数。原论文取 60：第 1 名 1/61，第 10 名 1/70，差距被压平，
 * 避免一路的第 1 名和另一路的第 20 名权重悬殊。对「两路都一般」的块更友好。
 */
export const RRF_K = 60;

/**
 * BM25 命中门槛之一：覆盖率下限（idf 加权）。
 * 挡住「长句里偶然蒙对一个词」；相关问题的覆盖率实测在 0.5 以上，无关问题通常是 0。
 */
export const BM25_MIN_COVERAGE = 0.35;

/**
 * BM25 命中门槛之二：出现在多少比例的文档里的词算「泛词」。
 * 「公司」「规定」这种词几乎每块都有，idf 极低，不能单独当成命中证据。
 *
 * 5% 是实测定的：20% 会让小语料上的门槛退化——15 个 chunk 的库里「公司」出现在
 * 3 块（正好 20%），idf 刚好等于门槛，「公司年会在哪办」就被放进来了。
 * 收紧到 5% 后，小语料要求命中「只有 1 块有的词」，大语料约等于「100 块里 5 块有的词」。
 */
export const BM25_COMMON_DF_RATIO = 0.05;

/** 重排前取多少个候选。越多越准也越慢越贵，12 是「够覆盖 + 输入不超两千 token」的折中 */
export const RERANK_MAX_CANDIDATES = 12;

/** 重排超时(ms)：超时就退回融合顺序，不让它拖住首字节 */
export const RERANK_TIMEOUT = 6_000;

/**
 * 重排分低于它就剔除（>= 保留）。
 * 0 分 = 模型认为这段完全回答不了；经评估集标定，1~2 分基本是「沾了个词边」的噪声，
 * 所以默认取 2：丢掉 0/1 分，保留 2 分及以上的「弱相关」。
 * 注意：只有 1 条候选时跳过重排，rerankScore 为 null，不受这个阈值影响。
 */
export const RERANK_MIN_SCORE = 2;

/**
 * 上传文件大小上限：20MB。
 * 上限来自两个约束：① multer 默认把文件读进内存，20MB × 并发数就是内存峰值；
 * ② 一份 20MB 的 PDF 大约 3000 页，一次导入要调几百次 embedding，本身就该拆分导入。
 */
export const RAG_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

/**
 * JSON body 上限（给不走 multipart 的文本导入用）：4MB。
 * Express 默认 100KB，中文按 UTF-8 一个字 3 字节，约 3.4 万字就被 413 挡住，
 * 真实文档基本都超——这是之前没法直接导入长文档的隐藏原因。
 */
export const RAG_JSON_BODY_LIMIT = "4mb";
