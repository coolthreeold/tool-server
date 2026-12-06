import { Controller, Get, Param, ParseIntPipe, Body, Post, Delete } from '@nestjs/common';
import { UserService } from "./user.service.js";
import { CreateUserDto } from "./create-user.dto.js";

@Controller('user')
export class UserController {

  constructor(private readonly userService: UserService) {}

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
