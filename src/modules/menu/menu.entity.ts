import { Column, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

@Entity("menu", { comment: "菜单表" })
export class Menu {
  @PrimaryGeneratedColumn({ comment: "主键ID" })
  id: number;

  /** 菜单编码，等于权限码去掉最后一段，全大写，发布后不可修改 */
  @Column({ length: 100, unique: true, comment: "菜单编码" })
  code: string;

  @Column({ length: 50, comment: "菜单名称" })
  name: string;

  @Column({ length: 100, default: "", comment: "标题" })
  title: string;

  @Column({ length: 100, default: "", comment: "菜单类型" })
  type: string;

  @Column({ length: 255, default: "", comment: "路由路径" })
  path: string;

  @Column({ length: 100, default: "", comment: "图标" })
  icon: string;

  @Column({ type: "int", default: 0, comment: "排序，越小越前" })
  sort: number;

  @Column({ length: 255, default: "", comment: "页面路径" })
  component: string;

  @Index("idx_menu_parent")
  @Column({ type: "int", default: 0, comment: "父菜单 id，0 表示顶级" })
  parentId: number;

  @Column({ type: "json", nullable: true, comment: "扩展配置" })
  meta: Record<string, unknown> | null;
}
