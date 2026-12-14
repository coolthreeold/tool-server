// import * as  fs from "fs";
// import * as path from "path";
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './config/app.module.js';
import { HttpExceptionFilter } from './exception/http-exception.filter.js';
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";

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

  const config = new DocumentBuilder().setTitle("Tool Manage API").setDescription("后台挂管理接口文档")
  .setVersion("1.0").addBearerAuth().build();

  const documentFactory = () => SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api", app, documentFactory);

  // 请求前缀
  app.setGlobalPrefix("/tool");
  // 全局注册 filters
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
