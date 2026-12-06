// Copyright (c) 2026 cdt0628@gmail.com
//
// This software is released under the MIT License.
// https://opensource.org/licenses/MIT
import { Entity, Column, Unique, PrimaryGeneratedColumn } from "typeorm";

@Entity("user", { comment: "用户表" })
@Unique(["username", "email", "phone"])
export class User {
  @PrimaryGeneratedColumn({ comment: "主键ID" })
  id: number;

  @Column({ unique: true, comment: "用户名" })
  username: string;

  @Column({ comment: "密码" })
  password: string;

  @Column({ unique: true, comment: "邮箱" })
  email: string;

  @Column({ unique: true, comment: "手机号" })
  phone: string;

  @Column({ comment: "角色/权限" })
  role: string;

  @Column({ comment: "头像" })
  avatar: string;

  @Column({ comment: "昵称" })
  nickname: string;

  @Column({ comment: "创建时间", default: () => "CURRENT_TIMESTAMP", type: "datetime" })
  create_time: Date;

  @Column({ comment: "更新时间", default: () => "CURRENT_TIMESTAMP", type: "datetime" })
  update_time: Date;

  @Column({ comment: "是否激活", default: () => "1", type: "int" })
  active: number;
}