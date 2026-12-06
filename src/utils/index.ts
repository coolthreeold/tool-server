// Copyright (c) 2026 cdt0628@gmail.com
//
// This software is released under the MIT License.
// https://opensource.org/licenses/MIT
import * as os from "os";
import * as fs from "fs";
import * as path from "path";
import { ResultCode, ResultMsg } from "../common/constants/result-code.js";


/**
 * 获取 mysql 用户名及密码,并将mysql 连接信息返回
 * @returns { username: string, password: string, database: string, port: number, host: string host: string }
 */
export function getMysqlConfig(env: string) {
  const homedir = os.homedir();
  // 在 hodir 读取到的目录下新建一个 .mysql 目录下创建无后缀名的 username password 文件，文件内容为 username password
  const usernamePath = path.resolve(homedir, ".mysql", "username");
  const passwordPath = path.resolve(homedir, ".mysql", "password");
  const username = fs.readFileSync(usernamePath, "utf-8").toString().trim();
  const password = fs.readFileSync(passwordPath, "utf-8").toString().trim();
  console.log(env);


  return {
    username,
    password,
    database: "tool-manage",
    port: 3306,
    host: "localhost",
    // 生产环境一定不能开启
    synchronize: env === "development",
  };
};

/**
 *  @description 统一返回请求方法
 *  @param data
 *  @returns { code: number, msg: string, data: any }
 */
export function commonResult<T>(code: ResultCode = ResultCode.SUCCESS, msg: string, data?: T) {
  return {
    code,
    msg: ResultMsg[code] ?? msg,
    data: data ?? null,
  };
}