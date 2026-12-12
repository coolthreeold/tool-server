import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  Min,
} from "class-validator";

export type DragbleMenuDto = Pick<CreateMenuDto, "sort"> & { id: number};

export class CreateMenuDto {
  @ApiProperty({ description: "菜单编码，如 SYSTEM:USER", example: "SYSTEM:USER" })
  @IsString()
  @Matches(/^[A-Z][A-Z0-9]*(:[A-Z][A-Z0-9]*)*$/, {
    message: "code 只能由大写字母和数字组成，层级用冒号分隔，且不能以冒号结尾",
  })
  code: string;

  @ApiProperty({ description: "菜单名称" })
  @IsString()
  @Length(1, 50)
  name: string;

  @ApiProperty({ description: "标题" })
  @IsString()
  @Length(1, 50)
  title: string;

  @ApiProperty({ description: "菜单类型" })
  @IsString()
  @Length(1, 50)
  type: string;

  @ApiPropertyOptional({ description: "前端路由路径" })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  path?: string;

  @ApiPropertyOptional({ description: "组件路径" })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  component: string;

  @ApiPropertyOptional({ description: "图标" })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  icon?: string;

  @ApiPropertyOptional({ description: "排序，越小越前", default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sort?: number;

  @ApiPropertyOptional({ description: "父菜单 id，0 表示顶级", default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  parentId?: number;

  @ApiPropertyOptional({ description: "扩展配置" })
  @IsOptional()
  @IsObject()
  meta?: Record<string, unknown>;
}
