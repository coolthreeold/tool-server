import {
  Column,
  CreateDateColumn,
  Entity,
  JoinTable,
  ManyToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

import { Permission } from "../permission/permission.entity.js";

@Entity("role", { comment: "角色表" })
export class Role {
  @PrimaryGeneratedColumn({ comment: "主键ID" })
  id: number;

  /** 机器标识，代码里判断超管用它，发布后不可改 */
  @Column({ length: 50, unique: true, comment: "角色标识" })
  name: string;

  /** 给人看的显示名称，后台可以改 */
  @Column({ length: 50, comment: "角色显示名称" })
  label: string;

  @Column({ type: "varchar", length: 100, nullable: true, comment: "角色描述" })
  description: string | null;

  @Column({ type: "boolean", default: true, comment: "是否启用" })
  status: boolean;

  @ManyToMany(() => Permission)
  @JoinTable({ name: "role_permission" })
  permissions: Permission[];

  @CreateDateColumn({ comment: "创建时间" })
  create_time: Date;

  @UpdateDateColumn({ comment: "更新时间" })
  update_time: Date;
}
