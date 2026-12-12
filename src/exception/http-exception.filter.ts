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
    console.log("==========status========", status);
    console.log("==========exception========", exception.message);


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

    response.status(status).json(commonResult(businessCode, exception.message));
  }
}
