// Copyright (c) 2026 cdt0628@gmail.com
//
// This software is released under the MIT License.
// https://opensource.org/licenses/MIT
import { IsEnum, IsInt, IsNotEmpty, IsString, IsOptional, Min } from 'class-validator';
import { Transform } from 'class-transformer';

export enum NodeEnv {
  DEVELOPMENT = 'development',
  PRODUCTION = 'production',
  TEST = 'test',
}

export class AppConfig {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv;

  @IsInt()
  @Min(1)
  @Transform(({ value }) => Number(value))
  PORT: number;

  @IsString()
  @IsNotEmpty()
  DB_HOST: string;

  @IsInt()
  @Min(1)
  @Transform(({ value }) => Number(value))
  DB_PORT: number;

  @IsString()
  @IsNotEmpty()
  DB_USER: string;

  @IsString()
  @IsOptional()
  DB_PASS: string;

  @IsString()
  @IsNotEmpty()
  DB_NAME: string;

  @IsString()
  @IsNotEmpty()
  JWT_SECRET: string;

    @IsString()
  AI_API_KEY: string;

  @IsString()
  AI_BASE_URL: string;

  @IsString()
  AI_MODEL?: string;

  // RAG 强依赖这三项，配置缺失应该在启动时就失败，而不是第一次检索才报错
  @IsString()
  @IsNotEmpty()
  EMBEDDING_API_KEY: string;

  @IsString()
  @IsNotEmpty()
  EMBEDDING_BASE_URL: string;

  @IsString()
  @IsNotEmpty()
  EMBEDDING_MODEL: string;

  // 辅助判断方法，很方便在业务里调用
  get isDev(): boolean {
    return this.NODE_ENV === NodeEnv.DEVELOPMENT;
  }

  get isProd(): boolean {
    return this.NODE_ENV === NodeEnv.PRODUCTION;
  }
}