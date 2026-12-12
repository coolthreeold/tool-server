export type UserPayload =  {
  userId: number;
  username: string;
  iat: number;
  exp: number;
  isSuperAdmin: boolean;
  permission: string[];
};