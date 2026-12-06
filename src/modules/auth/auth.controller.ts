import { Body, Controller, Post, UseFilters } from '@nestjs/common';
import { Public } from './public.decorator.js';
import { AuthService } from './auth.service.js';
import { HttpExceptionFilter } from '../../exception/http-exception.filter.js';
import { commonResult } from '../../utils/index.js';
import { ResultCode } from '../../common/constants/result-code.js';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @Post("/login")
  async login(@Body() params: { username: string, password: string }) {
    const data = await this.authService.login(params.username, params.password);

    if (data === ResultCode.USER_NOT_EXIST) {
      return commonResult(ResultCode.USER_NOT_EXIST, "用户不存在");
    } else if (data === ResultCode.PASSWORD_ERROR) {
      return commonResult(ResultCode.PASSWORD_ERROR, "密码错误");
    }

    return commonResult(200, "登录成功", data);
  }
}
