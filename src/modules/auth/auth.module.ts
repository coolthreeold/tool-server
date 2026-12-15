import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { UserModule } from "../user/user.module.js";
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PermissionModule } from "../permission/permission.module.ts"

// user.module.js 中 exports [UserService] 之后，这里引入 UserModule， autn.service.ts 中就可以注入 UserService
@Module({
  imports: [UserModule, PermissionModule, JwtModule.registerAsync({
    global: true,
    inject: [ConfigService],
    useFactory: (config: ConfigService) => {
      return {
        secret: config.get('JWT_SECRET'),
        signOptions: {
          expiresIn: "24h"
        }
      };
    }
  })],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
