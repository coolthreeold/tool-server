// src/modules/rag/rag-storage.service.ts
import { mkdir, rmdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";

import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

/**
 * 原始文件落盘。
 *
 * 为什么存文件而不是只存文本：出问题时要能拿原文件复核「是解析错了还是原文就没有」，
 * 另外换切分策略重新导入、或者以后接 OCR，都还需要原文件。
 *
 * 目录结构：<root>/<hash 前 2 位>/<hash>/<消毒后的文件名>
 *   分层是为了避免单目录下堆几万个文件（NTFS/ext4 都会明显变慢）。
 *   用内容 hash 做目录名：同一份内容重复上传会落在同一目录，不会无限膨胀。
 */
@Injectable()
export class RagStorageService {
  private readonly logger = new Logger(RagStorageService.name);
  private readonly root: string;

  constructor(private readonly configService: ConfigService) {
    const configured = this.configService.get<string>("RAG_STORAGE_DIR");
    this.root = resolve(configured ?? join(process.cwd(), "storage", "rag"));
  }

  get rootDir(): string {
    return this.root;
  }

  /**
   * 文件名消毒。
   * 原始文件名来自用户，直接拼路径会有 `../../etc/passwd` 这种穿越风险，
   * 也会因为 Windows 不允许 `: * ? " < > |` 而写盘失败。
   */
  sanitizeName(filename: string): string {
    const base = filename.split(/[\\/]/).pop() ?? "file";

    const cleaned = base
      .replace(/[:*?"<>|\\/]/g, "_")
      .replace(/[\u0000-\u001f]/g, "")
      .replace(/^\.+/, "")
      .trim();

    // 留出扩展名，长文件名截断到 80 字符，避免超过文件系统 255 字节限制（中文占 3 字节）
    if (cleaned.length <= 80) return cleaned || "file";
    const dot = cleaned.lastIndexOf(".");
    const ext = dot > 0 ? cleaned.slice(dot) : "";
    return cleaned.slice(0, 80 - ext.length) + ext;
  }

  /** 保存并返回相对路径（用 `/` 分隔，便于入库和跨平台展示） */
  async save(buffer: Buffer, filename: string, fileHash: string): Promise<string> {
    const dir = join(this.root, fileHash.slice(0, 2), fileHash);
    const safeName = this.sanitizeName(filename);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, safeName), buffer);

    return ["", relative(this.root, join(dir, safeName))].join("").replace(/\\/g, "/").replace(/^\//, "");
  }

  /** 把入库的相对路径还原成绝对路径，并确保没有跑出 root */
  resolveInRoot(relPath: string): string | null {
    if (!relPath) return null;
    // 只接受相对路径：绝对路径直接拒绝，别给「用 /etc/x 覆盖任意文件」的机会
    if (isAbsolute(relPath)) return null;

    const target = resolve(this.root, normalize(relPath));
    const rel = relative(this.root, target);
    if (rel.startsWith("..") || isAbsolute(rel)) return null;

    return target;
  }

  /**
   * 删除文档时连带删文件。
   * 返回值语义：true = 这次真的删掉了一个文件；false = 没有文件可删（路径为空/文件本来就不在）。
   * 为什么不是「删成功就 true」：`rm(force: true)` 对不存在的文件也静默成功，
   * 直接返回 true 会让接口谎报 fileRemoved，前端提示「已清理文件」其实什么都没删。
   * 注意 false 不抛错——删文档不能因为文件缺失而失败，数据库记录才是权威。
   */
  async remove(relPath: string | null): Promise<boolean> {
    const target = relPath ? this.resolveInRoot(relPath) : null;
    if (!target) return false;

    try {
      const info = await stat(target);
      if (!info.isFile()) return false;
    } catch {
      return false;
    }

    try {
      await rm(target, { force: true });
      // 顺手清掉空的 hash 目录，别留一堆空文件夹。
      // 用 rmdir 而不是 rm：rem 对目录要求 recursive，会连里面的东西一起删；
      // 这里只想删「空目录」，非空说明同一内容还挂着别的名字，rmdir 会失败、正是我们要的。
      await rmdir(dirname(target)).catch(() => undefined);
      return true;
    } catch (error) {
      // 删文件失败不能阻断删文档：数据库记录才是权威，文件残留只是浪费磁盘
      this.logger.warn(`删除文件失败 ${target}: ${String(error)}`);
      return false;
    }
  }

  /** 给日志用：把绝对路径缩成 root 相对路径 */
  toLogPath(absPath: string): string {
    return relative(this.root, absPath).split(sep).join("/");
  }
}
