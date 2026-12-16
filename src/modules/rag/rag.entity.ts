// src/modules/rag/rag.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

/**
 * 枚举值用 as const 定义一次，同时喂给数据库枚举和 TS 类型。
 * 好处：加一个状态只改一行，不会出现「DB 里能存、TS 里没有」的错位。
 */
export const DOC_STATUS = ["pending", "chunking", "embedding", "ready", "failed"] as const;
export type DocStatus = (typeof DOC_STATUS)[number];

// docx 是上传功能加进来的：Word 文档是最常见的知识库载体
export const SOURCE_TYPE = ["md", "pdf", "docx", "image", "url", "txt"] as const;
export type SourceType = (typeof SOURCE_TYPE)[number];

@Entity("rag_document", { comment: "RAG 文档表" })
export class RagDocument {
  @PrimaryGeneratedColumn({ type: "int", unsigned: true, comment: "主键ID" })
  id: number;

  @Column({ length: 255, comment: "文档标题" })
  title: string;

  // 展开成可变数组：TypeORM 的 enum 参数声明是 any[]，readonly 元组过不了类型检查
  @Column({ type: "enum", enum: [...SOURCE_TYPE], comment: "来源类型" })
  sourceType: SourceType;

  // union 类型(string | null)会被反射成 Object，必须显式写 type
  @Column({ type: "varchar", length: 512, nullable: true, comment: "源文件路径，用于追溯和重导" })
  sourcePath: string | null;

  @Index("idx_doc_hash")
  @Column({ type: "char", length: 32, comment: "文件 md5，未变更则跳过重算" })
  fileHash: string;

  @Column({ type: "enum", enum: [...DOC_STATUS], default: "pending", comment: "处理状态" })
  status: DocStatus;

  @Column({ type: "int", unsigned: true, default: 0, comment: "分块数量" })
  chunkCount: number;

  @CreateDateColumn({ comment: "创建时间" })
  createTime: Date;

  @UpdateDateColumn({ comment: "更新时间" })
  updateTime: Date;
}

@Entity("rag_chunk", { comment: "RAG 分块表" })
@Index("uk_chunk_doc_seq", ["documentId", "chunkIndex"], { unique: true })
export class RagChunk {
  @PrimaryGeneratedColumn({ type: "int", unsigned: true, comment: "主键ID" })
  id: number;

  @Column({ type: "int", unsigned: true, comment: "文档ID" })
  documentId: number;

  @Column({ type: "int", unsigned: true, comment: "文档内分块序号" })
  chunkIndex: number;

  @Column({ type: "text", comment: "分块内容" })
  content: string;

  /**
   * 这一块在文档里的位置（Markdown 标题路径，例如「报销标准 / 住宿费」）。
   *
   * 为什么不从 content 里现解析：content 确实带着「【标题 / 章节】」前缀，
   * 但那是给向量看的（让孤立的一块也能被理解），属于展示格式而非数据；
   * 一旦以后调前缀模板、或用户上传的正文本身以【】开头，解析就会错。
   * 单独存一列，检索时直接带出来拼「来源」，稳定得多。
   * 老数据这一列为空，读取时再退化成从前缀解析（见 rag.service.ts 的 sectionOf）。
   */
  @Column({ type: "varchar", length: 512, default: "", comment: "标题路径，用于标注引用位置" })
  headingPath: string;

  @Column({ type: "mediumblob", nullable: true, comment: "向量(Float32Array buffer)" })
  embedding: Buffer | null;

  @Column({ length: 64, default: "", comment: "生成该向量的模型名，换模型时靠它筛出待重算的" })
  embeddingModel: string;

  @Column({ type: "smallint", unsigned: true, default: 0, comment: "向量维度，防止新旧维度混算" })
  embeddingDim: number;

  @Column({ type: "int", unsigned: true, default: 0, comment: "内容 token 数" })
  tokenCount: number;

  @CreateDateColumn({ comment: "创建时间" })
  createTime: Date;
}

@Entity("rag_document_role", { comment: "文档-角色授权表" })
export class RagDocumentRole {
  @PrimaryColumn({ type: "int", unsigned: true, comment: "文档ID" })
  documentId: number;

  @Index("idx_doc_role_role")
  @PrimaryColumn({ type: "int", unsigned: true, comment: "角色ID" })
  roleId: number;
}
