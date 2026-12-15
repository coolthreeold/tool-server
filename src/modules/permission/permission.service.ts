// import { CACHE_MANAGER } from "@nestjs/cache-manager";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
// import type { Cache } from "cache-manager";
import { Repository } from "typeorm";
import { User } from "../user/user.entity.ts";
import { Permission } from "./permission.entity.js";
import { PERMISSION_CODE_CONST } from "../../config/abac.constant.ts";

@Injectable()
export class PermissionService implements OnModuleInit {
  private static readonly CACHE_TTL_MS = 300_000; // 5 分钟
  private readonly logger = new Logger(PermissionService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Permission)
    private readonly permissionRepository: Repository<Permission>,
    // @Inject(CACHE_MANAGER)
    // private readonly cache: Cache,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.syncPermissionCodes();
  }

  /**
   * 把常量表里的权限码同步进 permission 表，只补不删。
   * RoleService 初始化角色权限前必须先调用它，否则找不到权限记录可挂。
   */
  async syncPermissionCodes(): Promise<void> {
    const codes = Object.values(PERMISSION_CODE_CONST);
    if (!codes.length) return;

    const rows = await this.permissionRepository.find({
      select: { code: true },
    });
    const existing = new Set(rows.map((row) => row.code));
    const missing = codes.filter((code) => !existing.has(code));
    if (!missing.length) return;

    await this.permissionRepository.save(
      missing.map((code) =>
        this.permissionRepository.create({ code, name: code, status: true }),
      ),
    );
    this.logger.log(`已同步 ${missing.length} 个权限点：${missing.join(", ")}`);
  }

  async getPermissionsByUserId(userId: number): Promise<string[]> {
    const codes = await this.loadFromDb(userId);
    return codes;
  }

  private cacheKey(userId: number): string {
    return `perm:${userId}`;
  }

  private async loadFromDb(userId: number): Promise<string[]> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: { roles: { permissions: true } },
    });

    if (!user || !user.active) return [];

    const codes = new Set<string>();
    for (const role of user.roles ?? []) {
      if (!role.status) continue;
      for (const permission of role.permissions ?? []) {
        codes.add(permission.code);
      }
    }
    return [...codes];
  }
}
