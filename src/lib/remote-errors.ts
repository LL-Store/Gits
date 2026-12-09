const AUTH_PATTERNS = [
  /authentication failed/i,
  /could not read username/i,
  /could not read password/i,
  /permission denied(?: \(publickey[^)]*\))?/i,
  /access denied/i,
  /invalid username or password/i,
  /host key verification failed/i,
  /terminal prompts disabled/i,
  /http 403|403 forbidden/i,
  /repository not found/i,
];

/**
 * 判断 git 失败输出是否属于“认证 / 权限”范畴。
 * 只在明确匹配时打开排查指引，避免把网络超时、非快进拒绝等情况误判成认证问题。
 */
export function isAuthFailure(detail: string): boolean {
  return AUTH_PATTERNS.some((pattern) => pattern.test(detail));
}
