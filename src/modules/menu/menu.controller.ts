import { Body, Controller, Post, Get, Delete, Param, ParseIntPipe } from '@nestjs/common';
import { MenuService } from "./menu.service.js";
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { CurrentUser } from "../user/currne-user.decorator.ts";
import { PermissionService } from "../permission/permission.service.ts";
import type { CreateMenuDto, DragbleMenuDto } from './create-menu.dto.js';
import type { JwtUser } from "../../types/jwt-user.d.ts";
import type { MenuResponseDto } from "./menu-response.dto.ts";
import { PERMISSION_CODE_CONST } from "../../config/abac.constant.ts";
import { RequiredPermission } from "../permission/permission.decorator.ts";
import { commonResult } from "../../utils/index.ts";

@Controller('menu')
export class MenuController {
  constructor(
    private readonly menuService: MenuService,
    private readonly permissionService: PermissionService
  ) {}

  @Post("create")
  @RequiredPermission(PERMISSION_CODE_CONST.MENU_CREATE)
  async create(@Body() dto: CreateMenuDto) {
    const result = await this.menuService.create(dto);

    return commonResult(200, "创建成功", result);
  }

  @Get("query")
  async query(@CurrentUser() user: JwtUser) {
    const permissions = user.isSuperAdmin ? undefined : await this.permissionService.getPermissionsByUserId(user.userId);
    const menus = await this.menuService.query(permissions);

    return commonResult(200, "查询成功", { menus });
  }

  @Post("update")
  @RequiredPermission(PERMISSION_CODE_CONST.MENU_UPDATE)
  async update(@Body() dto: CreateMenuDto & { id: number }) {
    const updated = await this.menuService.update(dto);
    return commonResult(200, "更新成功", updated);
  }

  @Delete("/delete/:id")
  @RequiredPermission(PERMISSION_CODE_CONST.MENU_DELETE)
  async delete(@Param("id", ParseIntPipe) id: number) {
    await this.menuService.delete(id);
    return commonResult(200, "删除成功", true);
  }

  @Post("dragbleMenu")
  @RequiredPermission(PERMISSION_CODE_CONST.MENU_UPDATE)
  async dragbleMenu(@Body() dto: { menus: DragbleMenuDto[] }) {
    const updated = await this.menuService.dragble(dto.menus);

    return commonResult(200, "更新成功", updated);
  }
}

