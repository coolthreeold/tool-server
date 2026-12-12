import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

import { Role } from "./role.entity.ts";
import { PermissionBriefDto } from "../permission/permission-response.dto.ts";

export class RoleResponseDto {
  @ApiProperty({ description: "主键ID" })
  id: number;

  @ApiProperty({ description: "角色名称", example: "SUPER_ADMIN" })
  name: string;

  @ApiPropertyOptional({ description: "角色描述", nullable: true })
  description: string | null;

  @ApiProperty({ description: "是否启用" })
  status: boolean;

  @ApiProperty({ description: "权限列表", type: () => [PermissionBriefDto] })
  permissions: PermissionBriefDto[];

  @ApiProperty({ description: "创建时间" })
  create_time: Date;

  @ApiProperty({ description: "更新时间" })
  update_time: Date;

  static from(entity: Role): RoleResponseDto {
    const dto = new RoleResponseDto();
    dto.id = entity.id;
    dto.name = entity.name;
    dto.description = entity.description;
    dto.status = entity.status;
    dto.permissions = (entity.permissions ?? []).map(PermissionBriefDto.from);
    dto.create_time = entity.create_time;
    dto.update_time = entity.update_time;
    return dto;
  }
}
