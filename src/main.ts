import * as  fs from "fs";
import * as path from "path";
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { HttpExceptionFilter } from './exception/http-exception.filter.js';

// 证书导入
// const dir = process.cwd();
// const httpsOptions = {
//   // 私钥
//   key: fs.readFileSync(path.resolve(dir, "./https/dengtao.xin.key")),
//   // 公钥
//   chart: fs.readFileSync(path.resolve(dir, "./https/dengtao.xin.pem")),
// };

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    cors: true
  });
  app.setGlobalPrefix("/tool");
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
