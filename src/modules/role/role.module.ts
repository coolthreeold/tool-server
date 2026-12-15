import { Module } from '@nestjs/common';
import { TypeOrmModule } from "@nestjs/typeorm";
import { Role } from "./role.entity.js";
import { RoleService } from "./role.service.js";
import { Permission } from "../permission/permission.entity.js";
import { PermissionModule } from "../permission/permission.module.ts";

@Module({
  // Permission 用于给角色批量挂权限码；PermissionModule 提供 syncPermissionCodes
  imports: [TypeOrmModule.forFeature([Role, Permission]), PermissionModule],
  providers: [RoleService],
  exports: [RoleService],
})

export class RoleModule {}
