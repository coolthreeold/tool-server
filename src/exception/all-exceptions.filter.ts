// src/exception/all-exceptions.filter.ts
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import type { Response } from "express";

import { HttpExceptionFilter } from "./http-exception.filter.ts";
import { commonResult } from "../utils/index.js";
import { ResultCode } from "../common/constants/result-code.js";

/**
 * 兜底过滤器。
 *
 * 为什么要它：`@Catch(HttpException)` 接不住 multer 抛的错误。
 * 用户传一个 30MB 文件时，multer 抛 `MulterError: File too large`，
 * 那不是 HttpException，会一路冒到 Nest 默认处理 → 前端收到 500，
 * 根本看不出是「文件太大」。这里把它翻译成 400 + 人能看懂的话。
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);
  private readonly httpFilter = new HttpExceptionFilter();

  catch(exception: unknown, host: ArgumentsHost) {
    // HttpException 仍交给原过滤器，保持既有响应结构不变
    if (exception instanceof HttpException) {
      return this.httpFilter.catch(exception, host);
    }

    const response = host.switchToHttp().getResponse<Response>();
    const name = exception instanceof Error ? exception.name : "";

    if (name === "MulterError") {
      const message = exception instanceof Error ? exception.message : "";
      const tooLarge = message.includes("File too large") || message.includes("limit");
      // 通常 Nest 的 FileInterceptor 会先把它转成 413(HttpException)，
      // 走到这里说明是更意外的 multer 错误，仍然给中文提示
      return response
        .status(tooLarge ? 413 : 400)
        .json(
          commonResult(
            ResultCode.SERVER_ERROR,
            tooLarge ? "文件太大：单个文件上限 20MB。请压缩，或拆成多份后分别导入。" : `文件上传失败：${message || "参数不合法"}`,
          ),
        );
    }

    this.logger.error(
      `未处理异常: ${exception instanceof Error ? exception.message : String(exception)}`,
      exception instanceof Error ? exception.stack : undefined,
    );

    return response
      .status(500)
      .json(commonResult(ResultCode.SERVER_ERROR, "服务器内部错误"));
  }
}
