import {
  Column,
  CreateDateColumn,
  Entity,
  JoinTable,
  ManyToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { Role } from "../role/role.entity.js";

@Entity("user", { comment: "用户表" })
export class User {
  @PrimaryGeneratedColumn({ comment: "主键ID" })
  id: number;

  @Column({ length: 50, unique: true, comment: "用户名" })
  username: string;

  /** bcrypt 哈希，默认不参与查询，登录时需 addSelect 显式取出 */
  @Column({ length: 255, select: false, comment: "密码" })
  password: string;

  @Column({ type: "varchar", length: 100, nullable: true, comment: "邮箱" })
  email: string | null;

  @Column({ type: "varchar", length: 20, nullable: true, comment: "手机号" })
  phone: string | null;

  @Column({ type: "varchar", length: 255, nullable: true, comment: "头像" })
  avatar: string | null;

  @Column({ type: "varchar", length: 50, nullable: true, comment: "昵称" })
  nickname: string | null;

  @Column({ type: "boolean", default: true, comment: "是否激活" })
  active: boolean;

  @ManyToMany(() => Role)
  @JoinTable({ name: "user_role" })
  roles: Role[];

  @CreateDateColumn({ comment: "创建时间" })
  create_time: Date;

  @UpdateDateColumn({ comment: "更新时间" })
  update_time: Date;
}
