export function formatBranch(branch?: string | null): string {
  const value = branch?.trim();
  if (!value) return 'HEAD';
  return value === '(detached)' ? '分离 HEAD' : value;
}
