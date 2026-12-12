import { Controller, Get, Param, ParseIntPipe, Body, Post, Delete, Req, UnauthorizedException } from '@nestjs/common';
import { UserService } from "./user.service.js";
import { commonResult } from '../../utils/index.js';
import type { Request } from "express";
import { ResultCode } from '../../common/constants/result-code.js';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

@ApiTags("用户管理")
@Controller('user')
export class UserController {

  constructor(private readonly userService: UserService) {}

  @Get("/getUserByToken")
  @ApiOperation({ summary: "根据 token 获取用户信息" })
  @ApiResponse({ status: 200, description: "成功获取用户信息" })
  async getUserByToken(@Req() request: Request) {
    if (!request["user"]) {
      throw new UnauthorizedException();
    }

    const find = await this.userService.findOne(request["user"].userId);

    return commonResult(ResultCode.SUCCESS, "用户获取成功", find);
  }

  @Get(":id")
  getUser(@Param("id", ParseIntPipe) id: number) {
    return this.userService.findOne(id);
  }

  @Delete("/delete/:id")
  delete(@Param("id", ParseIntPipe) id: number) {
    return this.userService.delete(id);
  }
}
