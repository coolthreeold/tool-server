import { Module } from '@nestjs/common';
import { UserController } from './user.controller.js';
import { TypeOrmModule } from "@nestjs/typeorm";
import { User } from "./user.entity.js";
import { UserService } from "./user.service.js";

// exports [UserService] 之后，其他的模块就可以在 module 中 imports UserModule , 然后就可以注入 [UserService]
@Module({
  imports: [TypeOrmModule.forFeature([User])],
  controllers: [UserController],
  providers: [UserService],
  exports: [UserService],
})

export class UserModule {}
