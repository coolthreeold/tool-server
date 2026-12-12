import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PERMISSION_KEY } from "./permission.decorator.js";

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // 没有标记权限，直接放行
    if (!required) return true;

    const user = context.switchToHttp().getRequest().user;
    // 超级管理员直接放行
    if (user.isSuperAdmin) return true;
    console.log("==========", user);


    const hasPermission = required.every((code) => user.permissions.includes(code));
    if (!hasPermission) {
      throw new ForbiddenException("无权限访问");
    }
    return hasPermission;
  }
}
