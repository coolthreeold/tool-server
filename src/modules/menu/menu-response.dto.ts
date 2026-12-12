import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

import { Menu } from "./menu.entity.ts";

export class MenuResponseDto {
  @ApiProperty({ description: "主键ID" })
  id: number;

  @ApiProperty({ description: "菜单编码", example: "SYSTEM:USER" })
  code: string;

  @ApiProperty({ description: "组件名称", example: "用户管理" })
  name: string;

  @ApiProperty({ description: "菜单名称", example: "用户管理" })
  title: string;

  @ApiProperty({ description: "前端路由路径", example: "/system/user" })
  path: string;

  @ApiProperty({ description: "图标" })
  icon: string;

  @ApiProperty({ description: "排序" })
  sort: number;

  @ApiProperty({ description: "组件路径" })
  component: string;

  @ApiProperty({ description: "父菜单 id，0 为顶级" })
  parentId: number;

  @ApiPropertyOptional({ description: "扩展配置", type: Object, nullable: true })
  meta: Record<string, unknown> | null;

  // @ApiProperty({ description: "子菜单", type: () => [MenuResponseDto] })
  // children: MenuResponseDto[];

  static from(entity: Menu): MenuResponseDto {
    const dto = new MenuResponseDto();
    dto.id = entity.id;
    dto.code = entity.code;
    dto.name = entity.name;
    dto.title = entity.title;
    dto.path = entity.path;
    dto.icon = entity.icon;
    dto.sort = entity.sort;
    dto.parentId = entity.parentId;
    dto.meta = entity.meta;
    dto.component = entity.component;
    // dto.children = [];
    return dto;
  }
}
