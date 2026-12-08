import { Controller, Get, Param, ParseIntPipe, Body, Post, Delete, Req, UnauthorizedException } from '@nestjs/common';
import { UserService } from "./user.service.js";
import { CreateUserDto } from "./create-user.dto.js";
import { commonResult } from '../../utils/index.js';
import type { Request } from "express";
import { ResultCode } from '../../common/constants/result-code.js';

@Controller('user')
export class UserController {

  constructor(private readonly userService: UserService) {}

  @Get("/getUserByToken")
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

  @Get()
  findAll() {
    return this.userService.findAll();
  }

  @Post("/create")
  create(@Body() body: CreateUserDto) {
    return this.userService.create(body);
  }

  @Delete("/delete/:id")
  delete(@Param("id", ParseIntPipe) id: number) {
    return this.userService.delete(id);
  }
}
