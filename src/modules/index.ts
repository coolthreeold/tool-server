// 用户模块
import { UserModule } from './user/user.module.ts';
// 权限模块
import { AuthModule } from './auth/auth.module.ts';
// 菜单管理
import { MenuModule } from "./menu/menu.module.ts";
// 角色管理
import { RoleModule } from "./role/role.module.ts";
// 权限管理
import { PermissionModule } from './permission/permission.module.ts';
// ai
import { AiModule } from "./ai/ai.module.ts";
// rag
import { RagModule } from './rag/rag.module.ts';

export default [
  // 用户模块
  UserModule,
  // 权限模块
  AuthModule,
  // 菜单管理
  MenuModule,
  // 角色管理
  RoleModule,
  // 权限管理
  PermissionModule,
  // ai
  AiModule,
  // rag
  RagModule,
];