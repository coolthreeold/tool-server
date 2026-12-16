// L2 归一化：返回新数组
export const l2Normalize = (vec: Float32Array): Float32Array => {
  let sum = 0;

  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];

  const inv = sum > 0 ? 1 / Math.sqrt(sum) : 0;
  const out = new Float32Array(vec.length);

  for (let i = 0; i < vec.length; i++) out[i] = vec[i] * inv;

  return out;
};

/** 归一化向量 → 入库 Buffer，1024 维固定 4096 字节 */
export function vectorToBuffer(vec: Float32Array): Buffer {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

/**
 * BLOB → Float32Array。
 * 关键：mysql2 返回的 Buffer 常常是内存池里的一段切片，byteOffset 不保证 4 字节对齐，
 * 直接 new Float32Array(buf.buffer, buf.byteOffset) 会抛 RangeError。
 * 所以老老实实拷贝一份，4KB 的开销可以忽略。
 */
export function bufferToVector(buf: Buffer): Float32Array {
  const out = new Float32Array(Math.floor(buf.byteLength / 4));
  new Uint8Array(out.buffer).set(buf);
  return out;
}

/** 单位向量点积 = 余弦相似度 */
export function dot(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw new Error(`维度不一致: ${a.length} vs ${b.length}`);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}