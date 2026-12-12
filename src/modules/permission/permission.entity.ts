import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity("permission", { comment: "权限表" })
export class Permission {
  @PrimaryGeneratedColumn({ comment: "主键ID" })
  id: number;

  @Column({ length: 100, unique: true, comment: "权限码，如 SYSTEM:USER:LIST" })
  code: string;

  @Column({ length: 50, comment: "权限名称" })
  name: string;

  @Column({ type: "boolean", default: true, comment: "是否启用" })
  status: boolean;
}
