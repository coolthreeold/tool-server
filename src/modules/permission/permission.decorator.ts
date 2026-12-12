import { SetMetadata } from "@nestjs/common";

export const PERMISSION_KEY = "permission" as const;
export const RequiredPermission = (...required: string[]) => SetMetadata(PERMISSION_KEY, required);
