import { Module } from '@nestjs/common';
import { TypeOrmModule } from "@nestjs/typeorm";
import { MenuService } from './menu.service.js';
import { MenuController } from "./menu.controller.js";
import { Menu } from "./menu.entity.js";
import { PermissionModule } from "../permission/permission.module.ts";

@Module({
  imports: [TypeOrmModule.forFeature([Menu]), PermissionModule],
  providers: [MenuService],
  controllers: [MenuController],
})

export class MenuModule {}
