/**
 * 权限码 -> 所属菜单 code
 * SYSTEM:USER:LIST -> SYSTEM:USER
 */
export function toMenuCode(permission: string): string {
  return permission.split(":").slice(0, -1).join(":");
}

/**
 * 权限码集合 -> 可见菜单 code 集合
 * [SYSTEM:USER:LIST] -> { SYSTEM, SYSTEM:USER }
 */
export function toVisibleMenuCodes(permissions: readonly string[]): Set<string> {
  const codes = new Set<string>();
  for (const permission of permissions) {
    const segments = permission.split(":");
    // 最后一段是操作，前面每一级都是菜单
    for (let i = 1; i < segments.length; i++) {
      codes.add(segments.slice(0, i).join(":"));
    }
  }
  return codes;
}
