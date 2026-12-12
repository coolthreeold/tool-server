import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";

import { IS_PUBLIC_KEY } from "./public.decorator.ts";
import { PermissionService } from "../permission/permission.service.ts";
import type { JwtPayload, JwtUser } from "../../types/jwt-user.d.ts";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly permissionService: PermissionService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 公开接口不验签、不查权限，省一次查询
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<{ user?: JwtUser; headers: Record<string, string | undefined> }>();

    const auth = request.headers.authorization;
    if (!auth?.startsWith("Bearer ")) {
      throw new UnauthorizedException("未登录");
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(
        auth.slice("Bearer ".length),
      );
    } catch {
      throw new UnauthorizedException("登录已过期，请重新登录");
    }

    // 超管不查库，靠 isSuperAdmin 在各处短路
    const permissions = payload.isSuperAdmin ? [] : await this.permissionService.getPermissionsByUserId(payload.userId);
    console.log("======canActivate============5", payload.isSuperAdmin);

    request.user = { ...payload, permissions };

    return true;
  }
}
