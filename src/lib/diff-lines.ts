/**
 * 行级 diff 对齐：把 unified diff 文本或两份文本对齐成左右并排的行记录。
 * 行表渲染只消费 DiffRow，不关心差异来自后端还是本地重算。
 */

export type DiffRowKind = 'context' | 'del' | 'add' | 'replace';

export interface DiffRow {
  kind: DiffRowKind;
  /** 旧文件行号（1-based）；删除 / 上下文 / 替换行存在。 */
  oldNo: number | null;
  /** 新文件行号（1-based）；新增 / 上下文 / 替换行存在。 */
  newNo: number | null;
  oldText: string | null;
  newText: string | null;
}

/** 把连续累积的删除 / 新增行配对成 replace，多出的一侧留空。 */
function pairRows(
  dels: { text: string; no: number }[],
  adds: { text: string; no: number }[],
): DiffRow[] {
  const rows: DiffRow[] = [];
  const common = Math.min(dels.length, adds.length);
  for (let i = 0; i < common; i += 1) {
    rows.push({
      kind: 'replace',
      oldNo: dels[i].no,
      newNo: adds[i].no,
      oldText: dels[i].text,
      newText: adds[i].text,
    });
  }
  for (let i = common; i < dels.length; i += 1) {
    rows.push({ kind: 'del', oldNo: dels[i].no, newNo: null, oldText: dels[i].text, newText: null });
  }
  for (let i = common; i < adds.length; i += 1) {
    rows.push({ kind: 'add', oldNo: null, newNo: adds[i].no, oldText: null, newText: adds[i].text });
  }
  return rows;
}

/** 解析后端 `git diff` 输出的 unified diff。 */
export function parseUnified(diff: string): DiffRow[] {
  const rows: DiffRow[] = [];
  const lines = diff.split('\n');
  let oldNo = 0;
  let newNo = 0;
  let pendingDel: { text: string; no: number }[] = [];
  let pendingAdd: { text: string; no: number }[] = [];

  const flush = () => {
    if (!pendingDel.length && !pendingAdd.length) return;
    rows.push(...pairRows(pendingDel, pendingAdd));
    pendingDel = [];
    pendingAdd = [];
  };

  for (const raw of lines) {
    if (raw.startsWith('@@')) {
      flush();
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
      oldNo = match ? Number(match[1]) - 1 : oldNo;
      newNo = match ? Number(match[2]) - 1 : newNo;
      continue;
    }
    // 元信息行：diff --git / index / --- / +++ / new file 等
    if (
      raw.startsWith('diff --git') ||
      raw.startsWith('index ') ||
      raw.startsWith('---') ||
      raw.startsWith('+++') ||
      raw.startsWith('new file') ||
      raw.startsWith('deleted file') ||
      raw.startsWith('rename ') ||
      raw.startsWith('similarity') ||
      raw.startsWith('old mode') ||
      raw.startsWith('new mode')
    ) {
      continue;
    }

    if (raw.startsWith('-')) {
      oldNo += 1;
      pendingDel.push({ text: raw.slice(1), no: oldNo });
    } else if (raw.startsWith('+')) {
      newNo += 1;
      pendingAdd.push({ text: raw.slice(1), no: newNo });
    } else {
      // 上下文行（含纯空行：行首是空格）
      flush();
      oldNo += 1;
      newNo += 1;
      const text = raw.startsWith(' ') ? raw.slice(1) : raw;
      rows.push({ kind: 'context', oldNo, newNo, oldText: text, newText: text });
    }
  }
  flush();
  return rows;
}

/** 行级 LCS：本地对两份文本做对齐，供编辑后实时重算。 */
export function alignLines(oldText: string, newText: string): DiffRow[] {
  const oldLines = oldText.replace(/\n$/, '').split('\n');
  const newLines = newText.replace(/\n$/, '').split('\n');
  const n = oldLines.length;
  const m = newLines.length;

  // LCS 长度表
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = oldLines[i] === newLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const dels: { text: string; no: number }[] = [];
  const adds: { text: string; no: number }[] = [];
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;

  const flushPending = () => {
    if (!dels.length && !adds.length) return;
    rows.push(...pairRows(dels, adds));
    dels.length = 0;
    adds.length = 0;
  };

  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      flushPending();
      rows.push({ kind: 'context', oldNo: i + 1, newNo: j + 1, oldText: oldLines[i], newText: newLines[j] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      dels.push({ text: oldLines[i], no: i + 1 });
      i += 1;
    } else {
      adds.push({ text: newLines[j], no: j + 1 });
      j += 1;
    }
  }
  while (i < n) {
    dels.push({ text: oldLines[i], no: i + 1 });
    i += 1;
  }
  while (j < m) {
    adds.push({ text: newLines[j], no: j + 1 });
    j += 1;
  }
  flushPending();
  return rows;
}

/** 统计新增 / 删除行数（替换行各算一增一删）。 */
export function countRows(rows: DiffRow[]): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const row of rows) {
    if (row.kind === 'add' || row.kind === 'replace') add += 1;
    if (row.kind === 'del' || row.kind === 'replace') del += 1;
  }
  return { add, del };
}
