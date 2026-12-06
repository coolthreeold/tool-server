// Copyright (c) 2026 cdt0628@gmail.com
//
// This software is released under the MIT License.
// https://opensource.org/licenses/MIT

import { Injectable, Res, UnauthorizedException } from '@nestjs/common';
import { UserService } from '../user/user.service.js';
import { JwtService } from '@nestjs/jwt';
import { ResultCode } from '../../common/constants/result-code.js';
import md5 from "md5";
import { User } from '../user/user.entity.js';

type UserInfo = Omit<User, 'password'>;

@Injectable()
export class AuthService {
  constructor(private userService: UserService, private readonly jwtService: JwtService) {}

  async login(username: string, password: string): Promise<ResultCode | { token: string; userinfo: UserInfo }> {
    const user = await this.userService.findByUsername(username);;
    const md5Password = md5(password).toUpperCase();

    if (!user) {
      return ResultCode.USER_NOT_EXIST;
    } else if (user?.password !== md5Password) {
      return ResultCode.PASSWORD_ERROR;
    }

    const payload = { username: user.username, userId: user.id};
    const { password: _password, ...res } = user;

    return {
      token: await this.jwtService.signAsync(payload),
      userinfo: res,
    };
  }
}
