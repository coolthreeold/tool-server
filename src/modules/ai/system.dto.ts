import { IsInt, IsNotEmpty, IsPositive, IsString, MaxLength, MinLength } from "class-validator";

/**
 * 注意这里必须是 class，不能是 interface。
 * TS 的 interface / type 在运行时被擦除，ValidationPipe 拿不到任何元数据，
 * 写了等于没写。
 */
export class StreamDto {
  @IsInt({ message: "conversationId 必须是整数" })
  @IsPositive({ message: "conversationId 必须大于 0" })
  conversationId!: number

  @IsString()
  @IsNotEmpty({ message: "content 不能为空" })
  @MinLength(1)
  @MaxLength(20_000, { message: "单次提问不能超过 20000 字符" })
  content!: string
}
