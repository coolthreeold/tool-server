import express from "express";
import type { JwtUser } from "./jwt-user.d.ts";

export {};

/**
 * AuthGuard 实际挂上去的是 JwtUser（payload + 运行时查出的 permissions）。
 * 之前声明成 UserPayload，字段名对不上（permission / permissions），
 * 导致业务里拿角色、拿权限都要 as any 强转。
 */
declare module "express" {
  interface Request {
    user?: JwtUser;
  }
}
