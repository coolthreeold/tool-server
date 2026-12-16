import { Module } from '@nestjs/common';
import { EmbeddingService } from "./embedding.service.ts";

@Module({
  providers: [EmbeddingService],
  exports: [EmbeddingService]
})
export class EmbeddingModule {}
