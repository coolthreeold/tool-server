import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Permission } from "./permission.entity.js";
import { PermissionService } from "./permission.service.js";
import { UserModule } from "../user/user.module.ts";
import { User } from "../user/user.entity.ts";

@Module({
  imports: [TypeOrmModule.forFeature([Permission, User]), UserModule],
  providers: [PermissionService],
  // AuthGuard 在 AppModule 中实例化，需要能从模块外部拿到 PermissionService
  exports: [PermissionService],
})

export class PermissionModule {}
