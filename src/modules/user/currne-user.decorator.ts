import { createParamDecorator, ExecutionContext } from "@nestjs/common";

import type { JwtUser } from "../../types/jwt-user.d.ts";

export const CurrentUser = createParamDecorator(
  (field: keyof JwtUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<{ user?: JwtUser }>();
    const user = request.user;
    return field ? user?.[field] : user;
  },
);
