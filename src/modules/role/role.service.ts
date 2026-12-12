import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { QueryFailedError, Repository } from "typeorm";
import { Role } from "./role.entity.ts";
import { RBAC_CONST } from "../../config/abac.constant.ts";

@Injectable()
export class RoleService implements OnModuleInit {
  private readonly logger = new Logger(RoleService.name);

  constructor(
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.ensureRole(RBAC_CONST.ROLE_DEFAULT_USER, "普通注册用户");
    await this.ensureRole(RBAC_CONST.ROLE_SUPER_ADMIN, "超级管理员");
  }

  /** 幂等创建内置角色，已存在则跳过 */
  private async ensureRole(name: string, label: string): Promise<void> {
    const exists = await this.roleRepository.existsBy({ name });
    if (exists) return;

    try {
      await this.roleRepository.save(
        this.roleRepository.create({ name, label, status: true }),
      );
      this.logger.log(`已创建内置角色 ${name}（${label}）`);
    } catch (error) {
      // 并发启动时另一个实例可能抢先插入，唯一索引冲突视为成功
      if (this.isDuplicateKey(error)) return;
      throw error;
    }
  }

  private isDuplicateKey(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) return false;
    const code = (error.driverError as { code?: string } | undefined)?.code;
    return code === "ER_DUP_ENTRY" || code === "23505";
  }
}
