import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, QueryFailedError, Repository } from "typeorm";
import { Role } from "./role.entity.ts";
import { Permission } from "../permission/permission.entity.js";
import { PermissionService } from "../permission/permission.service.ts";
import {
  DEFAULT_USER_PERMISSIONS,
  PERMISSION_CODE_CONST,
  RBAC_CONST,
} from "../../config/abac.constant.ts";

@Injectable()
export class RoleService implements OnModuleInit {
  private readonly logger = new Logger(RoleService.name);

  constructor(
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(Permission)
    private readonly permissionRepository: Repository<Permission>,
    private readonly permissionService: PermissionService,
  ) {}

  async onModuleInit(): Promise<void> {
    // 先确保权限点已经入库，否则下面挂不到任何权限
    await this.permissionService.syncPermissionCodes();

    const defaultRole = await this.ensureRole(
      RBAC_CONST.ROLE_DEFAULT_USER,
      "普通注册用户",
    );
    const adminRole = await this.ensureRole(
      RBAC_CONST.ROLE_SUPER_ADMIN,
      "超级管理员",
    );

    await this.assignPermissions(defaultRole, DEFAULT_USER_PERMISSIONS);
    await this.assignPermissions(adminRole, Object.values(PERMISSION_CODE_CONST));
  }

  /** 幂等创建内置角色，已存在则直接返回（带权限关系） */
  private async ensureRole(name: string, label: string): Promise<Role> {
    const existing = await this.roleRepository.findOne({
      where: { name },
      relations: { permissions: true },
    });
    if (existing) return existing;

    try {
      const created = await this.roleRepository.save(
        this.roleRepository.create({ name, label, status: true }),
      );
      this.logger.log(`已创建内置角色 ${name}（${label}）`);
      created.permissions = [];
      return created;
    } catch (error) {
      // 并发启动时另一个实例可能抢先插入，唯一索引冲突视为成功
      if (this.isDuplicateKey(error)) {
        return this.roleRepository.findOneOrFail({
          where: { name },
          relations: { permissions: true },
        });
      }
      throw error;
    }
  }

  /** 按权限码覆盖角色的权限集合，内容没变化就不写库 */
  private async assignPermissions(role: Role, codes: string[]): Promise<void> {
    const permissions = codes.length
      ? await this.permissionRepository.findBy({ code: In(codes) })
      : [];

    const current = new Set((role.permissions ?? []).map((item) => item.code));
    const next = new Set(permissions.map((item) => item.code));
    const unchanged =
      current.size === next.size && [...next].every((code) => current.has(code));
    if (unchanged) return;

    role.permissions = permissions;
    await this.roleRepository.save(role);
    this.logger.log(
      `角色 ${role.name} 权限已更新为 ${permissions.length} 项`,
    );
  }

  private isDuplicateKey(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) return false;
    const code = (error.driverError as { code?: string } | undefined)?.code;
    return code === "ER_DUP_ENTRY" || code === "23505";
  }
}
