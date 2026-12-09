import { EditorState } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { getStyleTags, type Tag } from '@lezer/highlight';
import { languageExtension } from '@/lib/editor-language';
import { gitsRules, type GitsRule } from '@/lib/editor-theme';

export interface LineToken {
  /** 相对整份文本的起始偏移。 */
  from: number;
  /** 相对整份文本的结束偏移。 */
  to: number;
  rule: GitsRule;
}

function ruleForTag(tag: Tag): GitsRule | undefined {
  for (const rule of gitsRules) {
    const list = Array.isArray(rule.tag) ? rule.tag : [rule.tag];
    for (const base of list) {
      // Tag.set 是自身到父标签的降 specificity 链，命中即归类。
      if (base.set.some((parent) => parent === tag)) return rule;
    }
  }
  return undefined;
}

/**
 * 对整份文本解析一次语法树，把着色 token 按绝对偏移返回；
 * 行表渲染时再按行区间裁剪，避免逐行独立解析造成的跨行结构失真。
 */
export function highlightLines(text: string, language: string): LineToken[] {
  if (!text) return [];
  const state = EditorState.create({ doc: text, extensions: [languageExtension(language)] });
  const tree = syntaxTree(state);
  const tokens: LineToken[] = [];

  tree.iterate({
    enter: (node) => {
      const styled = getStyleTags(node);
      if (!styled) return;
      const list = styled.tags;
      const rule = list.map(ruleForTag).find((item): item is GitsRule => Boolean(item));
      if (rule && node.to > node.from) {
        tokens.push({ from: node.from, to: node.to, rule });
      }
    },
  });

  // 内层节点后出现，渲染时覆盖外层：按起始偏移、再按结束偏移升序。
  tokens.sort((a, b) => a.from - b.from || a.to - b.to);
  return tokens;
}

export interface TextPart {
  text: string;
  rule?: GitsRule;
}

/** 把整份文本的 token 裁剪到某一行区间，切成可渲染片段（内层覆盖外层）。 */
export function sliceTokens(tokens: LineToken[], start: number, end: number, lineText: string): TextPart[] {
  if (end <= start) return [{ text: lineText }];
  const hits = tokens.filter((t) => t.to > start && t.from < end);
  if (!hits.length) return [{ text: lineText }];

  // 断点：行边界 + 每个 token 边界
  const points = new Set<number>([start, end]);
  for (const t of hits) {
    if (t.from > start) points.add(t.from);
    if (t.to < end) points.add(t.to);
  }
  const breaks = [...points].sort((a, b) => a - b);
  const parts: TextPart[] = [];
  for (let i = 0; i < breaks.length - 1; i += 1) {
    const s = breaks[i];
    const e = breaks[i + 1];
    const inner = hits.filter((t) => t.from <= s && t.to >= e).at(-1);
    parts.push({ text: lineText.slice(s - start, e - start), rule: inner?.rule });
  }
  return parts;
}

/** 计算每行在整份文本中的 [start, end) 偏移区间。 */
export function lineOffsets(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let start = 0;
  for (const line of text.split('\n')) {
    ranges.push([start, start + line.length]);
    start += line.length + 1;
  }
  return ranges;
}
