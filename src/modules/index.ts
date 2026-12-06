// Copyright (c) 2026 cdt0628@gmail.com
//
// This software is released under the MIT License.
// https://opensource.org/licenses/MIT

// 用户模块
import { UserModule } from './user/user.module.js';
// 权限模块
import { AuthModule } from './auth/auth.module.js';


export default [
  // 用户模块
  UserModule,
  // 权限模块
  AuthModule,
];