// import * as  fs from "fs";
// import * as path from "path";
import { NestFactory } from '@nestjs/core';
import { json, urlencoded } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, ObserveInstrument } from './config/app.module.js';
import { HttpExceptionFilter } from './exception/http-exception.filter.js';
import { AllExceptionsFilter } from './exception/all-exceptions.filter.js';
import { RAG_JSON_BODY_LIMIT } from './config/rag.constant.ts';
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
  // bodyParser: false —— 关掉 Nest 默认的解析器（JSON 只有 100KB），下面自己按需要设置上限
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    cors: true,
    bodyParser: false,
  });

  // 中文按 UTF-8 一个字 3 字节，默认 100KB 约 3.4 万字就 413；文本导入放宽到 4MB。
  // 文件上传走 multipart，不受这里限制（multer 自己有 limits）。
  app.use(json({ limit: RAG_JSON_BODY_LIMIT }));
  app.use(urlencoded({ extended: true, limit: RAG_JSON_BODY_LIMIT }));

  const config = new DocumentBuilder().setTitle("Tool Manage API").setDescription("后台挂管理接口文档")
  .setVersion("1.0").addBearerAuth().build();

  const documentFactory = () => SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api", app, documentFactory);

  // 请求前缀
  app.setGlobalPrefix("/tool");
  // 全局注册 filters：HttpException 用原格式，其余（含 multer 报错）走兜底
  app.useGlobalFilters(new AllExceptionsFilter(), new HttpExceptionFilter());
  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
