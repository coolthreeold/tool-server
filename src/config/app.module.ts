import { Module } from "@nestjs/common";
// 环境校验
import { validateSync } from "class-validator";
import { plainToInstance } from "class-transformer";
import { AppConfig, NodeEnv } from "../config/app.config.js";
import { ConfigModule, ConfigService } from "@nestjs/config";
// 数据库连接
import { TypeOrmModule } from "@nestjs/typeorm";
import { createObserveModule } from "@nestjs/observe";
// 全局守卫
import guards from "../modules/guards.js";
// 模块集合
import modules from "../modules/index.js";
// import { CacheModule } from "@nestjs/cache-manager";
// import { createKeyv } from "@keyv/redis";

const env = process.env.NODE_ENV ?? NodeEnv.DEVELOPMENT;

// 环境校验
function validateConfig(rawEnv: Record<string, unknown>): AppConfig {
  // 只挑选我们需要的配置项，过滤系统多余环境变量
  const picked = {
    NODE_ENV: rawEnv.NODE_ENV,
    PORT: rawEnv.PORT,
    DB_HOST: rawEnv.DB_HOST,
    DB_PORT: rawEnv.DB_PORT,
    DB_USER: rawEnv.DB_USER,
    DB_PASS: rawEnv.DB_PASS,
    DB_NAME: rawEnv.DB_NAME,
    JWT_SECRET: rawEnv.JWT_SECRET,
    AI_API_KEY: rawEnv.AI_API_KEY,
    AI_BASE_URL: rawEnv.AI_BASE_URL,
    AI_MODEL: rawEnv.AI_MODEL,
    EMBEDDING_API_KEY: rawEnv.EMBEDDING_API_KEY,
    EMBEDDING_BASE_URL: rawEnv.EMBEDDING_BASE_URL,
    EMBEDDING_MODEL: rawEnv.EMBEDDING_MODEL,
  };

  const config = plainToInstance(AppConfig, picked, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(config, {
    skipMissingProperties: false,
    whitelist: true,
  });

  if (errors.length > 0) {
    throw new Error(`环境变量校验失败：\n${JSON.stringify(errors, null, 2)}`);
  }

  return config;
}

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: [`.env.${env}.local`, `.env.${env}`, ".env"],
      isGlobal: true,
      validate: validateConfig,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig>) => {
        return {
          type: "mysql",
          host: configService.get("DB_HOST"),
          port: configService.get("DB_PORT"),
          username: configService.get("DB_USER"),
          password: configService.get("DB_PASS"),
          database: configService.get("DB_NAME"),
          synchronize: configService.get("NODE_ENV") === NodeEnv.DEVELOPMENT,
          // synchronize: true,
          autoLoadEntities: true,
          allowPublicKeyRetrieval: true,
          extra: {
            allowPublicKeyRetrieval: true,
          },
        }
      }
    }),
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? "YOUR_APP_KEY",
      appSecret: process.env.OBSERVE_APP_SECRET ?? "YOUR_APP_SECRET",
      serviceId: "tool-server",
    }),
    // CacheModule.registerAsync({
    //   isGlobal: true,
    //   useFactory: () => {
    //     return {
    //       stores: [createKeyv("redis://127.0.0.1:6379")],
    //       ttl: 300_000,
    //     }
    //   }
    // }),
    ...modules,
  ],
  providers: [
    ...guards,
  ],
})

export class AppModule {}
