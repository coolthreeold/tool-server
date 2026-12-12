import { Body, Controller, Post } from '@nestjs/common';
import { Public } from './public.decorator.js';
import { AuthService } from './auth.service.js';
import { commonResult } from '../../utils/index.js';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @Post("/login")
  async login(@Body() params: { username: string, password: string }) {
    const data = await this.authService.login(params.username, params.password);
    return commonResult(200, "登录成功", data);
  }
}
