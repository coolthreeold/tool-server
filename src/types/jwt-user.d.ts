/** JWT payload 里的内容，也就是签发时写进去的 */
export interface JwtPayload {
  userId: number;
  username: string;
  isSuperAdmin: boolean;
}

/** 验签后挂到 request.user 上的内容，比 payload 多了运行时查出来的权限 */
export interface JwtUser extends JwtPayload {
  permissions: string[];
}
