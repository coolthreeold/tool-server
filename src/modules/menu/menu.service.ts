import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { QueryFailedError, Repository, In } from "typeorm";
import { Menu } from "./menu.entity.ts";
import { CreateMenuDto, DragbleMenuDto } from "./create-menu.dto.ts";
import { MenuResponseDto } from "./menu-response.dto.ts";
import { toVisibleMenuCodes } from "../../utils/permission.util.ts";
import { PERMISSION_CODE_CONST } from "../../config/abac.constant.ts";

@Injectable()
export class MenuService {
  private readonly logger = new Logger(MenuService.name);

  constructor(
    @InjectRepository(Menu)
    private readonly menuRepository: Repository<Menu>,
  ) {}

  async create(dto: CreateMenuDto): Promise<MenuResponseDto> {
    const parentId = dto.parentId ?? 0;

    if (parentId === 0) {
      if (dto.code.includes(":")) {
        throw new BadRequestException("顶级菜单的 code 不能包含冒号");
      }
    } else {
      const parent = await this.menuRepository.findOneBy({ id: parentId });
      if (!parent) {
        throw new BadRequestException(`父菜单 ${parentId} 不存在`);
      }
    }

    const exists = await this.menuRepository.existsBy({ code: dto.code });
    if (exists) {
      throw new ConflictException(`菜单编码 ${dto.code} 已存在`);
    }

    const menu = this.menuRepository.create(this.format(dto));

    let saved: Menu;
    try {
      saved = await this.menuRepository.save(menu);
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        throw new ConflictException(`菜单编码 ${dto.code} 已存在`);
      }
      throw error;
    }

    this.warnIfNoPermission(dto.code);
    return MenuResponseDto.from(saved);
  }

  async query(permissions?: readonly string[]): Promise<MenuResponseDto[]> {
    const menus = await this.menuRepository.find({
      order: { sort: "desc" },
    });

    const visibleCodes = permissions ? toVisibleMenuCodes(permissions) : null;
    const filtered = visibleCodes
      ? menus.filter((menu) => visibleCodes.has(menu.code))
      : menus;

    // return this.buildTree(filtered);
    return filtered;
  }

  private format(dto: CreateMenuDto) {
    return {
      code: dto.code,
      name: dto.name,
      path: dto.path ?? "",
      icon: dto.icon ?? "",
      sort: dto.sort ?? 0,
      parentId: dto.parentId ?? 0,
      component: dto.component ?? "",
      title: dto.title ?? "",
      type: dto.type ?? "",
      meta: dto.meta ?? null,
    };
  }

  private isDuplicateKey(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) return false;
    const code = (error.driverError as { code?: string } | undefined)?.code;
    // MySQL: ER_DUP_ENTRY    PostgreSQL: 23505
    return code === "ER_DUP_ENTRY" || code === "23505";
  }

  /**
   * 菜单建了但没有任何权限码引用它时记一条警告。
   * 这种菜单会存在于数据库里，但普通用户永远看不到，属于配置疏漏。
   */
  private warnIfNoPermission(code: string): void {
    const matched = Object.values(PERMISSION_CODE_CONST).some((permission) => permission.startsWith(`${code}:`));
    if (!matched) {
      this.logger.warn(
        `菜单 ${code} 没有对应的权限码，普通用户永远不会看到它，请补充常量`,
      );
    }
  }

  async update(dto: CreateMenuDto & { id: number }) {
    const menu = await this.menuRepository.findOneBy({ id: dto.id });

    if (!menu) {
      throw new BadRequestException(`菜单 ${dto.title} 不存在`);
    }
    const format = this.format(dto);
    const updated = await this.menuRepository.save({ ...format, id: dto.id });

    return MenuResponseDto.from(updated);
  }

  async delete(id: number) {
    return await this.menuRepository.delete(id);
  }

  // 拖拽节点
  async dragble(dragbleMenus: DragbleMenuDto[]) {
    if (dragbleMenus.length < 2) {
      throw new BadRequestException("至少需要两个节点才能交换顺序");
    }

    const ids = dragbleMenus.map((item) => item.id);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException("节点 id 不能重复");
    }

    const menus = await this.menuRepository.find({ where: { id: In(ids) } });
    if (menus.length !== ids.length) {
      const found = new Set(menus.map((m) => m.id));
      const missing = ids.filter((id) => !found.has(id));
      throw new NotFoundException(`菜单不存在：${missing.join(", ")}`);
    }

    await this.menuRepository.manager.transaction(async (manager) => {
      for (const item of dragbleMenus) {
        await manager.update(Menu, item.id, { sort: item.sort });
      }
    });

    return true;
  }
}
