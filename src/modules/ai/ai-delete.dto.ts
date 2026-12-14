import { ArrayNotEmpty, ArrayUnique, IsArray, IsInt } from 'class-validator'
import { Type } from 'class-transformer'

export class DeleteConversationDto {
  @IsArray()
  @ArrayNotEmpty({ message: "ids 不能为空" })
  @ArrayUnique()
  @Type(() => Number)
  @IsInt({ each: true })
  ids!: number[]
}
