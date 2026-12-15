export const RBAC_CONST = {
  // 角色名称
  ROLE_SUPER_ADMIN: "SUPER_ADMIN",
  ROLE_DEFAULT_USER: "DEFAULT_USER",
  // 初始化管理员账号
  DEFAULT_ADMIN_USERNAME: "admin",
  DEFAULT_ADMIN_PASSWORD: "123456",
} as const;

/** 页面操作类型：权限码最后一段只能从这里取，保证全项目动作命名一致 */
export const PERMISSION_ACTION = {
  VIEW: "VIEW",
  LIST: "LIST",
  DETAIL: "DETAIL",
  CREATE: "CREATE",
  UPDATE: "UPDATE",
  DELETE: "DELETE",
} as const;

export type PermissionAction =
  (typeof PERMISSION_ACTION)[keyof typeof PERMISSION_ACTION];

/**
 * 菜单编码常量。
 * 规则：菜单 code 是权限码去掉最后一段后的完整路径，全大写、用冒号分层，
 * 例如权限码 SYSTEM:USER:LIST 对应菜单 code SYSTEM:USER。
 */
export const MENU_CODE_CONST = {
  // 公共菜单（普通用户也能看到）
  HOME: "SY",
  AI: "AI",
  // 系统管理子树
  SYSTEM: "SYSTEM",
  SYSTEM_USER: "SYSTEM:USER",
  SYSTEM_ROLE: "SYSTEM:ROLE",
  SYSTEM_PERMISSION: "SYSTEM:PERMISSION",
  MENU: "MENU",
} as const;

/** 拼权限码：菜单code + 冒号 + 操作 */
export function buildPermissionCode(
  menuCode: string,
  action: PermissionAction,
): string {
  return `${menuCode}:${action}`;
}

/** 固定的权限代码 */
export const PERMISSION_CODE_CONST = {
  // 公共菜单（首页、AI）
  HOME_VIEW: buildPermissionCode(MENU_CODE_CONST.HOME, PERMISSION_ACTION.VIEW),
  AI_VIEW: buildPermissionCode(MENU_CODE_CONST.AI, PERMISSION_ACTION.VIEW),
  // 用户管理
  USER_LIST: buildPermissionCode(MENU_CODE_CONST.SYSTEM_USER, PERMISSION_ACTION.LIST),
  USER_DETAIL: buildPermissionCode(MENU_CODE_CONST.SYSTEM_USER, PERMISSION_ACTION.DETAIL),
  USER_CREATE: buildPermissionCode(MENU_CODE_CONST.SYSTEM_USER, PERMISSION_ACTION.CREATE),
  USER_UPDATE: buildPermissionCode(MENU_CODE_CONST.SYSTEM_USER, PERMISSION_ACTION.UPDATE),
  USER_DELETE: buildPermissionCode(MENU_CODE_CONST.SYSTEM_USER, PERMISSION_ACTION.DELETE),
  // 角色管理
  ROLE_LIST: buildPermissionCode(MENU_CODE_CONST.SYSTEM_ROLE, PERMISSION_ACTION.LIST),
  ROLE_CREATE: buildPermissionCode(MENU_CODE_CONST.SYSTEM_ROLE, PERMISSION_ACTION.CREATE),
  ROLE_UPDATE: buildPermissionCode(MENU_CODE_CONST.SYSTEM_ROLE, PERMISSION_ACTION.UPDATE),
  ROLE_DELETE: buildPermissionCode(MENU_CODE_CONST.SYSTEM_ROLE, PERMISSION_ACTION.DELETE),
  // 权限管理
  PERMISSION_LIST: buildPermissionCode(MENU_CODE_CONST.SYSTEM_PERMISSION, PERMISSION_ACTION.LIST),
  // 菜单管理
  MENU_LIST: buildPermissionCode(MENU_CODE_CONST.MENU, PERMISSION_ACTION.LIST),
  MENU_CREATE: buildPermissionCode(MENU_CODE_CONST.MENU, PERMISSION_ACTION.CREATE),
  MENU_UPDATE: buildPermissionCode(MENU_CODE_CONST.MENU, PERMISSION_ACTION.UPDATE),
  MENU_DELETE: buildPermissionCode(MENU_CODE_CONST.MENU, PERMISSION_ACTION.DELETE),
} as const;

/**
 * 普通注册用户默认拥有的权限码。
 * 只给公共菜单 —— 后台管理类菜单不该给普通用户看。
 * 注意：这里每一项的前缀都必须能在 menu 表里找到同 code 的菜单，否则权限有了菜单也不显示。
 */
export const DEFAULT_USER_PERMISSIONS: string[] = [
  PERMISSION_CODE_CONST.HOME_VIEW,
  PERMISSION_CODE_CONST.AI_VIEW,
];
