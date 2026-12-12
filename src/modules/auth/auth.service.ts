import { Injectable, UnauthorizedException } from '@nestjs/common';
import { UserService } from '../user/user.service.js';
import { JwtService } from '@nestjs/jwt';
import md5 from "md5";
import { UserResponseDto } from "../user/user-response.dto.ts";

@Injectable()
export class AuthService {
  constructor(
    private userService: UserService,
    private readonly jwtService: JwtService
  ) {}

  async login(username: string, password: string) {
    const user = await this.userService.findByUsername(username);
    const md5Password = md5(password).toUpperCase();
    console.log("======login============1");

    if (!user) {
      throw new UnauthorizedException("用户不存在");
    }

    console.log("======login============2");
    if (user.password !== md5Password) {
      throw new UnauthorizedException("密码错误");
    }

    console.log("======login============3");
    if (!user.active) {
      throw new UnauthorizedException("账号已禁用");
    }

    console.log("======login============4");
    const permInfo = await this.userService.getUserPermission(user.id);
    const payload = { username: user.username, userId: user.id, isSuperAdmin: permInfo.isSuperAdmin };

    return {
      accessToken: await this.jwtService.signAsync(payload),
      user: UserResponseDto.from(user),
      ...permInfo,
    };
  }
}
