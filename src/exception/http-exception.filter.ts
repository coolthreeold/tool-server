// Copyright (c) 2026 cdt0628@gmail.com
//
// This software is released under the MIT License.
// https://opensource.org/licenses/MIT

import { ExceptionFilter, Catch, ArgumentsHost, HttpException } from '@nestjs/common';
import { Request, Response } from 'express';
import { commonResult } from '../utils/index.js';
import { ResultCode, ResultMsg } from "../common/constants/result-code.js";

@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    // const request = ctx.getRequest<Request>();
    const status = exception.getStatus();


    let businessCode: ResultCode;
    if (status === 401) {
      businessCode = ResultCode.UNAUTHORIZED;
    } else if (status === 403) {
      businessCode = ResultCode.FORBIDDEN;
    } else if (status === 404) {
      businessCode = ResultCode.NOT_FOUND;
    } else {
      businessCode = ResultCode.SERVER_ERROR;
    }

    // 413 默认文案是英文的「File too large」，前端直接弹给用户看不懂也没法处理，
    // 这里换成能指导操作的中文：要么压缩，要么拆成多份导入。
    const message =
      status === 413
        ? "文件太大：单个文件上限 20MB。请压缩，或拆成多份后分别导入。"
        : exception.message;

    response.status(status).json(commonResult(businessCode, message));
  }
}
