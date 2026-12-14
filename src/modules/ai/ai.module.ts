import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiController } from './ai.controller.ts';
import { Conversation, Message } from "./ai.entity.ts";
import { AiService } from "./ai.service.ts";

@Module({
  imports: [TypeOrmModule.forFeature([Conversation, Message])],
  controllers: [AiController],
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}
