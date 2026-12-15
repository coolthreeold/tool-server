import { Controller, Get, Param, ParseIntPipe, Body, Post, Delete, Req, UnauthorizedException } from '@nestjs/common';
import { UserService } from "./user.service.js";
import { commonResult } from '../../utils/index.js';
import type { Request } from "express";
import { ResultCode } from '../../common/constants/result-code.js';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthService } from "../auth/auth.service.ts";
import { Public } from "../auth/public.decorator.js";

@ApiTags("用户管理")
@Controller('user')
export class UserController {

  constructor(
    private readonly userService: UserService,
    private readonly anthService: AuthService,
  ) {}


  @Get(":id")
  getUser(@Param("id", ParseIntPipe) id: number) {
    return this.userService.findOne(id);
  }

  @Delete("/delete/:id")
  delete(@Param("id", ParseIntPipe) id: number) {
    return this.userService.delete(id);
  }

  @Public()
  @Post("/register")
  @ApiOperation({ summary: "用户注册" })
  async register(@Body() body: { username: string, password: string }) {
    await this.userService.register(body);
    const data = await this.anthService.login(body.username, body.password);

    return commonResult(ResultCode.SUCCESS, "用户注册成功", data);
  }
}
