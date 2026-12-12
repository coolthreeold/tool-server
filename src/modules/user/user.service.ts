import { Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DeleteResult, Repository } from "typeorm";
import { User } from "./user.entity.ts";
import { Role } from "../role/role.entity.ts";
import { RBAC_CONST } from "../../config/abac.constant.ts";
import md5 from "md5";

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
  ) {}

  delete(id: number): Promise<DeleteResult> {
    return this.userRepository.delete(id);
  }

  /**
   * 按用户名查询，用于登录校验。
   * password 列配置了 select: false，必须用 addSelect 显式取回，否则永远是 undefined。
   */
  findByUsername(username: string): Promise<User | null> {
    return this.userRepository
      .createQueryBuilder("user")
      .addSelect("user.password")
      .where("user.username = :username", { username })
      .getOne();
  }

  findOne(id: number) {
    return this.userRepository.findOneBy({ id });
  }

  // 注册用户
  async register(dto: { username: string; password: string }): Promise<User> {
    // 这里要 await！
    const existUser = await this.userRepository.findOneBy({ username: dto.username });
    if (existUser) {
      throw new UnauthorizedException("用户名已存在");
    }

    const defaultRole = await this.roleRepo.findOneBy({ name: RBAC_CONST.ROLE_DEFAULT_USER });
    if (!defaultRole) {
      throw new NotFoundException("默认角色不存在，请先初始化！");
    }

    const user = this.userRepository.create({
      username: dto.username,
      password: md5(dto.password).toUpperCase(),
      roles: [defaultRole],
    });

    return this.userRepository.save(user);
  }

  // 获取用户权限信息
  async getUserPermission(userId: number) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: {
        roles: {
          permissions: true,
        },
      },
    });

    if (!user) throw new NotFoundException("用户不存在");

    const isSuperAdmin = user.roles.some((role) => role.name === RBAC_CONST.ROLE_SUPER_ADMIN);
    const permissionCodes = new Set<string>();

    if (!isSuperAdmin) {
      user.roles.forEach((role) => {
        role.permissions?.forEach((perm) => {
          permissionCodes.add(perm.code);
        });
      });
    }

    return {
      isSuperAdmin,
      permissions: Array.from(permissionCodes),
    };
  }
}
