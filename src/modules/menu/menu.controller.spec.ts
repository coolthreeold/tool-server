import { Test, TestingModule } from '@nestjs/testing';
import { MenuController } from './menu.controller.js';
import { describe, beforeEach, it, expect } from "vitest";

describe('MenuController', () => {
  let controller: MenuController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MenuController],
    }).compile();

    controller = module.get<MenuController>(MenuController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
