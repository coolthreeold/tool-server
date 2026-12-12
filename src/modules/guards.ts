import { APP_GUARD } from "@nestjs/core";
import { PermissionGuard } from "./permission/permission.guard.ts";
import { AuthGuard } from "./auth/auth.guard.ts";

export default [
  {
    provide: APP_GUARD,
    useClass: AuthGuard,
  },
  {
    provide: APP_GUARD,
    useClass: PermissionGuard,
  }
];