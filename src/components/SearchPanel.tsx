import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { searchText } from '@/lib/api';
import { useEditorStore } from '@/stores/editor';
import { useRepoStore } from '@/stores/repo';
import { useUiStore } from '@/stores/ui';
import type { SearchFile, SearchResult } from '@/types';

const EMPTY: SearchResult = { files: [], total: 0, truncated: false, error: null };

function baseName(path: string): string {
  return path.split('/').filter(Boolean).pop() || path;
}

function dirName(path: string): string {
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

/** 把一行文本切成 [前, 命中, 后] 三段用于高亮 */
function splitHit(text: string, query: string, caseSensitive: boolean) {
  if (!query) return { before: text, hit: '', after: '' };
  const hay = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const index = hay.indexOf(needle);
  if (index < 0) return { before: text, hit: '', after: '' };
  return {
    before: text.slice(0, index),
    hit: text.slice(index, index + needle.length),
    after: text.slice(index + needle.length),
  };
}

export function SearchPanel() {
  const workspace = useRepoStore((state) => state.workspace);
  const selectFile = useRepoStore((state) => state.selectFile);
  const setView = useUiStore((state) => state.setView);
  const showToast = useUiStore((state) => state.showToast);

  const [query, setQuery] = useState('');
  const [replace, setReplace] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [include, setInclude] = useState('');
  const [exclude, setExclude] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [result, setResult] = useState<SearchResult>(EMPTY);
  const [searching, setSearching] = useState(false);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const runRef = useRef(0);

  // 切到搜索视图就把焦点放到输入框，跟 VS Code 一致
  useEffect(() => {
    window.setTimeout(() => inputRef.current?.focus(), 30);
  }, []);

  const run = async () => {
    if (!workspace) return;
    if (!query.trim()) {
      setResult(EMPTY);
      return;
    }
    const token = ++runRef.current;
    setSearching(true);
    try {
      const next = await searchText(workspace.root, query, {
        include,
        exclude,
        caseSensitive,
        wholeWord,
        regex: useRegex,
      });
      if (token !== runRef.current) return;
      setResult(next);
      if (next.error) showToast(next.error, 'fail');
    } catch (error) {
      if (token !== runRef.current) return;
      showToast(`搜索失败：${error instanceof Error ? error.message : String(error)}`, 'fail');
    } finally {
      if (token === runRef.current) setSearching(false);
    }
  };

  const open = (file: SearchFile, line: number) => {
    setView('workspace');
    void selectFile(file.path).then(() => {
      useEditorStore.getState().requestJump(`${file.path}`, line);
    });
  };

  const counts = useMemo(() => {
    const files = result.files.length;
    return { files, total: result.total };
  }, [result]);

  return (
    <aside className="side search-side" aria-label="搜索">
      <div className="side-head compact">
        <span className="sh-title">搜索</span>
        <span className="grow" />
        <button
          className="icon-btn"
          title="刷新结果"
          onClick={() => void run()}
          disabled={!workspace || !query.trim()}
        >
          <Icon name="refresh" size={14} />
        </button>
        <button
          className="icon-btn"
          title="清空搜索结果"
          onClick={() => {
            setQuery('');
            setResult(EMPTY);
            inputRef.current?.focus();
          }}
        >
          <Icon name="x" size={13} />
        </button>
      </div>

      <div className="search-form">
        <div className="sf-row">
          <button
            className="sf-arrow"
            title={showReplace ? '收起替换' : '展开替换'}
            onClick={() => setShowReplace((value) => !value)}
          >
            <Icon name={showReplace ? 'chevDown' : 'chev'} size={18} />
          </button>
          <div className="sf-box">
            <input
              ref={inputRef}
              className="sf-input"
              value={query}
              placeholder="搜索…"
              spellCheck={false}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void run();
                }
              }}
            />
            <div className="sf-flags">
              <button
                className={`flag ${caseSensitive ? 'on' : ''}`}
                title="区分大小写（Aa）"
                onClick={() => setCaseSensitive((value) => !value)}
              >Aa</button>
              <button
                className={`flag ${wholeWord ? 'on' : ''}`}
                title="全字匹配（ab）"
                onClick={() => setWholeWord((value) => !value)}
              ><span className="flag-underline">ab</span></button>
              <button
                className={`flag ${useRegex ? 'on' : ''}`}
                title="使用正则表达式（.*）"
                onClick={() => setUseRegex((value) => !value)}
              >.*</button>
              <button
                className={`flag ${showFilters ? 'on' : ''}`}
                title="包含 / 排除文件"
                onClick={() => setShowFilters((value) => !value)}
              ><Icon name="more" size={12} /></button>
            </div>
          </div>
        </div>

        {showReplace && (
          <div className="sf-row">
            <span className="sf-arrow ghost" />
            <div className="sf-box">
              <input
                className="sf-input"
                value={replace}
                placeholder="替换…"
                spellCheck={false}
                onChange={(event) => setReplace(event.target.value)}
              />
              <div className="sf-flags">
                <button
                  className="flag"
                  title="替换需要逐条确认，先点击结果行的替换图标"
                  onClick={() => showToast('替换功能按条确认：在结果行点击替换图标才会写入文件', 'info')}
                ><span className="flag-underline">AB</span></button>
              </div>
            </div>
          </div>
        )}

        {showFilters && (
          <>
            <div className="sf-field">
              <label htmlFor="sf-include">包含的文件</label>
              <div className="sf-box">
                <input
                  id="sf-include"
                  value={include}
                  placeholder="如 *.md, src/**/*.ts"
                  spellCheck={false}
                  onChange={(event) => setInclude(event.target.value)}
                />
              </div>
            </div>
            <div className="sf-field">
              <label htmlFor="sf-exclude">排除的文件</label>
              <div className="sf-box">
                <input
                  id="sf-exclude"
                  value={exclude}
                  placeholder="如 *.lock, dist/**, .DS_Store"
                  spellCheck={false}
                  onChange={(event) => setExclude(event.target.value)}
                />
              </div>
            </div>
          </>
        )}

        <div className="sf-hint">
          {!workspace && <span>还没有打开文件夹</span>}
          {workspace && !query.trim() && <span>输入关键字后回车开始搜索</span>}
          {workspace && query.trim() && (
            <span>
              {searching
                ? '正在搜索…'
                : result.error
                  ? '搜索出错'
                  : `${counts.total} 个结果 · ${counts.files} 个文件${result.truncated ? '（已截断）' : ''}`}
            </span>
          )}
        </div>
      </div>

      <div className="search-results">
        {result.files.map((file) => {
          const isOpen = !collapsed.includes(file.path);
          return (
            <div className="search-file" key={file.path}>
              <button
                className="search-file-head"
                onClick={() =>
                  setCollapsed((current) =>
                    current.includes(file.path)
                      ? current.filter((item) => item !== file.path)
                      : [...current, file.path],
                  )
                }
              >
                <Icon name={isOpen ? 'chevDown' : 'chev'} size={14} />
                <Icon name="file" size={13} />
                <span className="search-file-name">{baseName(file.path)}</span>
                <span className="search-file-dir">{dirName(file.path)}</span>
                <span className="search-file-count">{file.matches.length}</span>
              </button>
              {isOpen &&
                file.matches.map((hit) => {
                  const parts = splitHit(hit.text, query, caseSensitive);
                  return (
                    <button
                      className="search-row"
                      key={`${file.path}:${hit.line}`}
                      title={`${file.path}:${hit.line}:${hit.column}`}
                      onClick={() => open(file, hit.line)}
                    >
                      <span className="search-line">{hit.line}</span>
                      <span className="search-text">
                        {parts.before}
                        <mark>{parts.hit}</mark>
                        {parts.after}
                      </span>
                    </button>
                  );
                })}
            </div>
          );
        })}
        {!result.files.length && query.trim() && !searching && !result.error && (
          <div className="search-empty">
            <Icon name="search" size={22} />
            <p>没有匹配的结果</p>
            <span>试试调整关键字，或用「包含/排除」缩小范围。</span>
          </div>
        )}
      </div>
    </aside>
  );
}
