import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

import { User } from "./user.entity.ts";
import { Role } from "../role/role.entity.ts";

/** 用户响应里的角色只给 id 和 name，避免把权限树整个展开 */
export class UserRoleBriefDto {
  @ApiProperty({ description: "角色ID" })
  id: number;

  @ApiProperty({ description: "角色名称", example: "SUPER_ADMIN" })
  name: string;

  static from(role: Pick<Role, "id" | "name">): UserRoleBriefDto {
    const dto = new UserRoleBriefDto();
    dto.id = role.id;
    dto.name = role.name;
    return dto;
  }
}

export class UserResponseDto {
  @ApiProperty({ description: "主键ID" })
  id: number;

  @ApiProperty({ description: "用户名" })
  username: string;

  @ApiPropertyOptional({ description: "邮箱", nullable: true })
  email: string | null;

  @ApiPropertyOptional({ description: "手机号", nullable: true })
  phone: string | null;

  @ApiPropertyOptional({ description: "头像", nullable: true })
  avatar: string | null;

  @ApiPropertyOptional({ description: "昵称", nullable: true })
  nickname: string | null;

  @ApiProperty({ description: "是否激活" })
  active: boolean;

  @ApiProperty({ description: "角色列表", type: () => [UserRoleBriefDto] })
  roles: UserRoleBriefDto[];

  @ApiProperty({ description: "创建时间" })
  create_time: Date;

  @ApiProperty({ description: "更新时间" })
  update_time: Date;

  /** 结构上不含 password，不依赖 select:false 这种运行时约定 */
  static from(entity: User): UserResponseDto {
    const dto = new UserResponseDto();
    dto.id = entity.id;
    dto.username = entity.username;
    dto.email = entity.email;
    dto.phone = entity.phone;
    dto.avatar = entity.avatar;
    dto.nickname = entity.nickname;
    dto.active = entity.active;
    dto.roles = (entity.roles ?? []).map(UserRoleBriefDto.from);
    dto.create_time = entity.create_time;
    dto.update_time = entity.update_time;
    return dto;
  }
}
