// src/modules/rag/rag.dto.ts
import { Transform, Type } from "class-transformer";
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { SOURCE_TYPE, type SourceType } from "./rag.entity.ts";

/** 导入一份文档。content 直接给文本，pdf 的解析放到外层做 */
export class IngestDocumentDto {
  @IsString()
  @IsNotEmpty({ message: "title 不能为空" })
  @MaxLength(255, { message: "title 最长 255 字符" })
  title!: string;

  @IsIn([...SOURCE_TYPE], { message: `sourceType 只能是 ${SOURCE_TYPE.join(" / ")}` })
  sourceType!: SourceType;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  sourcePath?: string;

  @IsString()
  @IsNotEmpty({ message: "content 不能为空" })
  content!: string;

  /** 授权给哪些角色。不传则默认授权给导入者自己的角色 */
  @IsOptional()
  @IsArray()
  @IsInt({ each: true, message: "roleIds 必须是整数数组" })
  roleIds?: number[];
}

/**
 * 上传文件的附加字段。
 * multipart 里所有字段都是字符串，roleIds 前端可能传 "1,2" 也可能传 "[1,2]"，
 * 所以在 controller 里统一解析，不在这里用 class-validator 硬卡类型。
 */
export class UploadDocumentDto {
  /** 不传就用文件名（去扩展名）当标题 */
  @IsOptional()
  @IsString()
  @MaxLength(255, { message: "title 最长 255 字符" })
  title?: string;

  /** 逗号分隔的角色 id，如 "1,2"；不传默认授权给上传者自己的角色 */
  @IsOptional()
  @IsString()
  roleIds?: string;
}

/** 检索入参。q 走 query string，所以 topK 需要手动转数字 */export class SearchQueryDto {
  @IsString()
  @IsNotEmpty({ message: "q 不能为空" })
  q!: string;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(20, { message: "topK 最大 20" })
  topK?: number;
}

/** 批量评估：一次丢多个问题，返回各自的命中情况，用来调阈值 */
export class EvalDto {
  @IsArray()
  @ArrayNotEmpty({ message: "questions 不能为空" })
  @IsString({ each: true })
  questions!: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  topK?: number;
}

/** 一条带标准答案的评估用例 */
export class EvalCaseDto {
  @IsString()
  @IsNotEmpty({ message: "question 不能为空" })
  question!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  keywords?: string[];

  @IsOptional()
  @IsBoolean()
  expectNone?: boolean;
}

/** 跑评估集：判定每条是否命中，并给出召回率 / 拒答率 */
export class EvalCasesDto {
  @IsArray()
  @ArrayNotEmpty({ message: "cases 不能为空" })
  @ValidateNested({ each: true })
  @Type(() => EvalCaseDto)
  cases!: EvalCaseDto[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  topK?: number;
}

/** 阈值扫描：不重启服务，一次跑出 0.30~0.65 的命中曲线 */
export class ScanThresholdDto extends EvalCasesDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  from?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  to?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  @Max(0.5)
  step?: number;
}
