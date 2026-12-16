// src/modules/menu/menu.controller.spec.ts
import { Test, TestingModule } from "@nestjs/testing";
import { beforeEach, describe, expect, it } from "vitest";
import { MenuController } from "./menu.controller.ts";
import { MenuService } from "./menu.service.ts";
import { PermissionService } from "../permission/permission.service.ts";

describe("MenuController", () => {
  let controller: MenuController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MenuController],
      providers: [
        { provide: MenuService, useValue: {} },
        { provide: PermissionService, useValue: {} },
      ],
    }).compile();

    controller = module.get<MenuController>(MenuController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });
});
