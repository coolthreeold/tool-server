// src/modules/rag/rag-storage.service.spec.ts
import { join } from "node:path";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { RagStorageService } from "./rag-storage.service.ts";

describe("RagStorageService", () => {
  let root: string;
  let service: RagStorageService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "rag-storage-"));
    service = new RagStorageService({ get: () => root } as never);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("按 hash 前两位分目录，返回以 / 分隔的相对路径", async () => {
    const path = await service.save(Buffer.from("hello"), "说明.md", "abcdef123456");

    expect(path).toBe("ab/abcdef123456/说明.md");

    const abs = join(root, "ab", "abcdef123456", "说明.md");
    expect(await readFile(abs, "utf8")).toBe("hello");
  });

  it("文件名消毒：去掉路径穿越和 Windows 非法字符", () => {
    expect(service.sanitizeName("../../etc/passwd")).toBe("passwd");
    expect(service.sanitizeName("a:b*c?.md")).toBe("a_b_c_.md");
    expect(service.sanitizeName("..\\..\\win.ini")).toBe("win.ini");
    expect(service.sanitizeName("....")).toBe("file");
  });

  it("超长文件名截断但仍保留扩展名", () => {
    const name = service.sanitizeName(`${"很长的名字".repeat(40)}.pdf`);
    expect(name.length).toBeLessThanOrEqual(80);
    expect(name.endsWith(".pdf")).toBe(true);
  });

  it("删除文件后原文件不存在；再删一次不报错但返回 false", async () => {
    const path = await service.save(Buffer.from("x"), "a.md", "ff00aa");

    expect(await service.remove(path)).toBe(true);
    await expect(stat(join(root, "ff", "ff00aa"))).rejects.toThrow();
    // 文件已经没了：不抛错，但要如实返回 false，别谎报「删掉了文件」
    expect(await service.remove(path)).toBe(false);
  });

  it("拒绝绝对路径和穿越路径，防止删到 root 外面", async () => {
    expect(service.resolveInRoot("/etc/passwd")).toBeNull();
    expect(service.resolveInRoot("../../etc/passwd")).toBeNull();
    expect(service.resolveInRoot("")).toBeNull();
    // 正常相对路径要能解析
    expect(service.resolveInRoot("ab/abcdef/file.md")).toContain("file.md");
  });
});
