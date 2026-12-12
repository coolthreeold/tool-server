import { CACHE_MANAGER } from "@nestjs/cache-manager";
import { Inject, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import type { Cache } from "cache-manager";
import { Repository } from "typeorm";
import { User } from "../user/user.entity.ts";

@Injectable()
export class PermissionService {
  private static readonly CACHE_TTL_MS = 300_000; // 5 分钟

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    // @Inject(CACHE_MANAGER)
    // private readonly cache: Cache,
  ) {}

  async getPermissionsByUserId(userId: number): Promise<string[]> {
    // const key = this.cacheKey(userId);

    // const cached = await this.cache.get<string[]>(key);
    // if (cached) return cached;

    const codes = await this.loadFromDb(userId);
    // await this.cache.set(key, codes, PermissionService.CACHE_TTL_MS);
    return codes;
  }

  /** 角色变更、权限变更、用户禁用后必须调用，否则最长 5 分钟内仍用旧权限 */
  // async evict(userId: number): Promise<void> {
  //   await this.cache.del(this.cacheKey(userId));
  // }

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
