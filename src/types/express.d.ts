import express from "express";
import type { UserPayload } from "./index.js";

export {};

declare module "express" {
  interface Request {
    user?: UserPayload;
  }
}