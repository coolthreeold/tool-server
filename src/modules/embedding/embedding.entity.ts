import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from "typeorm";

// 向量实体
@Entity("embedding")
export class Embedding {
  @PrimaryGeneratedColumn({ type: "bigint"})
  id: number;

  @Column({ type: "text" })
  content: string;

  @Column({ type: "json", nullable: true })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}