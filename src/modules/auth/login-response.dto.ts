import { ApiProperty } from "@nestjs/swagger";

import { UserResponseDto } from "../user/user-response.dto.ts";

export class LoginResponseDto {
  @ApiProperty({ description: "访问令牌（Bearer）" })
  accessToken: string;

  @ApiProperty({ description: "当前登录用户", type: () => UserResponseDto })
  user: UserResponseDto;
}
