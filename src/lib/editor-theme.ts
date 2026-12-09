import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags, type Tag } from '@lezer/highlight';
import { EditorView } from '@codemirror/view';

/** 行表 / 编辑器共用的着色规则：Tag 映射到 CSS 变量与字重样式。 */
export interface GitsRule {
  tag: Tag | Tag[];
  color?: string;
  italic?: boolean;
  bold?: boolean;
  underline?: boolean;
}

export const gitsRules: GitsRule[] = [
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.definitionKeyword, tags.modifier], color: 'var(--cm-keyword)' },
  { tag: [tags.name, tags.variableName], color: 'var(--cm-name)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--cm-function)' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--cm-type)' },
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--cm-property)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--cm-string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--cm-number)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--cm-comment)', italic: true },
  { tag: [tags.operator, tags.punctuation, tags.separator], color: 'var(--cm-operator)' },
  { tag: [tags.tagName, tags.angleBracket], color: 'var(--cm-tag)' },
  { tag: [tags.heading, tags.heading1, tags.heading2, tags.heading3, tags.heading4, tags.heading5, tags.heading6, tags.strong], color: 'var(--cm-heading)', bold: true },
  { tag: tags.emphasis, italic: true },
  { tag: tags.quote, color: 'var(--cm-keyword)' },
  { tag: tags.monospace, color: 'var(--cm-property)' },
  { tag: tags.escape, color: 'var(--cm-number)' },
  { tag: tags.link, color: 'var(--cm-link)', underline: true },
  { tag: tags.invalid, color: 'var(--del)' },
];

/** 编辑器与只读对比视图共用的主题与高亮，保证两边看起来是同一个编辑器。 */
export const gitsHighlight = HighlightStyle.define(
  gitsRules.map((rule) => ({
    tag: rule.tag,
    color: rule.color,
    fontStyle: rule.italic ? 'italic' : undefined,
    fontWeight: rule.bold ? '600' : undefined,
    textDecoration: rule.underline ? 'underline' : undefined,
  })),
);

export const gitsTheme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--text)',
    backgroundColor: 'var(--bg-main)',
    fontSize: 'var(--code-size)',
  },
  '.cm-scroller': {
    fontFamily: 'var(--mono)',
    lineHeight: '1.65',
    overflow: 'auto',
  },
  '.cm-content': {
    padding: '10px 0 40px',
    caretColor: 'var(--text)',
  },
  '.cm-line': { padding: '0 14px 0 8px' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-main)',
    color: 'var(--text-3)',
    borderRight: '1px solid var(--border-soft)',
    fontFamily: 'var(--mono)',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 14px', minWidth: '38px' },
  '.cm-foldGutter .cm-gutterElement': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '0 4px',
  },
  '.cm-foldGutter span': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '14px',
    height: '14px',
    padding: '0',
    fontSize: '13px',
    lineHeight: '1',
  },
  '.cm-activeLine': { backgroundColor: 'var(--bg-active-row)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--bg-active-row)', color: 'var(--text)' },
  '.cm-selectionBackground, ::selection': { backgroundColor: 'var(--accent-weak)' },
  '&.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--accent-weak)' },
  '.cm-cursor': { borderLeftColor: 'var(--text)' },
  '.cm-matchingBracket': { backgroundColor: 'var(--accent-weak)', outline: '1px solid var(--accent-line)' },
  '.cm-searchMatch': { backgroundColor: 'var(--cm-search)', outline: '1px solid var(--accent-line)' },
  '.cm-panels': { backgroundColor: 'var(--bg-elev)', color: 'var(--text)' },
  '.cm-tooltip': { backgroundColor: 'var(--bg-elev)', border: '1px solid var(--border)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--bg-sel)', border: '1px solid var(--border)', color: 'var(--text-2)' },
});


export { syntaxHighlighting };
