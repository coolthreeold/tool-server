import { IsInt, IsNotEmpty, IsPositive, IsString, MaxLength, MinLength } from "class-validator";
import { Type } from "class-transformer";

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

/**
 * 重新生成：不新建用户消息，只用「指定的那条回答之前」的上下文再答一次。
 * messageId 是数据库里的 assistant 消息 id，不是前端临时 key——
 * 前端必须先把 done 事件的 messageId 落进消息，才能带上这个 id。
 */
export class RegenerateDto {
  /**
   * @Type(() => Number) 不是可选项，是必须的。
   * TypeORM 的 bigint 列读出来是 string（mysql2 的 supportBigNumbers），
   * 所以前端把 done 事件里的 messageId 原样回传时，到这儿是 "156" 而不是 156，
   * @IsInt 会直接判为非法 → 400。加上这个转换，"156" 和 156 都接受。
   */
  @Type(() => Number)
  @IsInt({ message: "conversationId 必须是整数" })
  @IsPositive({ message: "conversationId 必须大于 0" })
  conversationId!: number

  @Type(() => Number)
  @IsInt({ message: "messageId 必须是整数" })
  @IsPositive({ message: "messageId 必须大于 0" })
  messageId!: number
}
