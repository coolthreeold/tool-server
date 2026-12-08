import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { IS_PUBLIC_KEY } from "./public.decorator.js";
import { IncomingHttpHeaders } from "http";
import type { Request } from "express";
import type { UserPayload } from "../../types/index.js";

@Injectable()
export class AuthGuard implements CanActivate {

  constructor(private jwtService: JwtService, private reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 登录接口无需鉴权
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;
    // 获取请求头中的 token
    const request: Request = context.switchToHttp().getRequest();
    const token = extractTokenFormHeader(request);
    if (token === null) {
      throw new UnauthorizedException();
    }

    try {
      const payload: UserPayload = await this.jwtService.verifyAsync(token, {
        secret: process.env.JWT_SECRET,
      });
      if (!payload.userId) {
        throw new Error("token 无效");
      }

      request["user"] = payload;
    } catch (error) {
      throw new UnauthorizedException();
    }

    return true;
  }
}

function extractTokenFormHeader(request: { headers: IncomingHttpHeaders }): string | null {
  const [type, token] = request.headers.authorization?.split(" ") ?? [];
  if (type !== "Bearer" || !token) return null;

  return token;
}