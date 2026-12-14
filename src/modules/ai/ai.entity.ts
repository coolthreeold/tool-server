import { Column, Entity, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn } from "typeorm";

// 会话
@Entity("conversation")
export class Conversation {
  @PrimaryGeneratedColumn({ type: "bigint"})
  id: number;

  @Column({ type: "bigint", comment: "用户 id"})
  userId: number;

  @Column({ default: "新对话", comment: "会话标题" })
  title: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

// 消息
@Entity("message")
export class Message {
  @PrimaryGeneratedColumn({ type: "bigint" })
  id: number;

  @Column({ type: "bigint", comment: "会话 id", nullable: false })
  conversationId: number;

  @Column({ type: "enum", enum: ["user", "assistant", "system"], comment: "角色", nullable: false })
  role: "user" | "assistant" | "system";

  @Column({ type: "text", comment: "消息内容", nullable: false })
  content: string;

  @Column({ type: "bigint", default: 0, comment: "提问消耗 token 数", nullable: false })
  promptTokens: number;

  @Column({ type: "bigint", default: 0, comment: "回答消耗 token 数", nullable: false })
  completionTokens: number;

  @Column({ type: "bigint", default: 0, comment: "总消耗 token 数", nullable: false })
  totalTokens: number;

  @Column({ type: "enum", enum: ["aborted", "completed", "failed"], comment: "状态", nullable: false })
  status: "aborted" | "completed" | "failed";

  @CreateDateColumn()
  createdAt: Date;
}