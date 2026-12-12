import { ApiProperty } from "@nestjs/swagger";

import { Permission } from "./permission.entity.ts";

/** 嵌在角色响应里用的精简权限 */
export class PermissionBriefDto {
  @ApiProperty({ description: "权限ID" })
  id: number;

  @ApiProperty({ description: "权限码", example: "SYSTEM:USER:LIST" })
  code: string;

  @ApiProperty({ description: "权限名称" })
  name: string;

  static from(entity: Permission): PermissionBriefDto {
    const dto = new PermissionBriefDto();
    dto.id = entity.id;
    dto.code = entity.code;
    dto.name = entity.name;
    return dto;
  }
}

export class PermissionResponseDto extends PermissionBriefDto {
  @ApiProperty({ description: "是否启用" })
  status: boolean;

  static fromEntity(entity: Permission): PermissionResponseDto {
    const dto = new PermissionResponseDto();
    dto.id = entity.id;
    dto.code = entity.code;
    dto.name = entity.name;
    dto.status = entity.status;
    return dto;
  }
}
