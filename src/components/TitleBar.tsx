import { BrandMark } from '@/components/BrandMark';
import { Icon } from '@/components/Icon';
import { MenuBar } from '@/components/MenuBar';
import { useEditorStore } from '@/stores/editor';
import { useRepoStore } from '@/stores/repo';
import { useSettingsStore } from '@/stores/settings';
import { isTauri } from '@/lib/api';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** 用「前段 + … + 文件名」的方式在有限宽度内展示完整路径，省略号两侧不留空隙 */
function fitPath(path: string, width: number, font: string) {
  if (!path || width <= 0) return path;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return path;
  ctx.font = font;
  const measure = (value: string) => ctx.measureText(value).width;
  if (measure(path) <= width) return path;

  const slash = path.lastIndexOf('/');
  const name = slash >= 0 ? path.slice(slash + 1) : path;
  const dir = path.slice(0, path.length - name.length);
  const tail = name || dir;
  const head = name ? dir : '';

  // 文件名优先完整保留，目录段从尾部逐字舍弃
  let low = 0;
  let high = head.length;
  let best = '';
  while (low <= high) {
    const mid = (low + high) >> 1;
    const candidate = `${head.slice(0, mid)}…${tail}`;
    if (measure(candidate) <= width) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (best) return best;

  // 连文件名都放不下时，退化为从文件名末尾截断
  let lowName = 0;
  let highName = tail.length;
  let clipped = '…';
  while (lowName <= highName) {
    const mid = (lowName + highName) >> 1;
    const candidate = `${tail.slice(0, mid)}…`;
    if (measure(candidate) <= width) {
      clipped = candidate;
      lowName = mid + 1;
    } else {
      highName = mid - 1;
    }
  }
  return clipped;
}

export function TitleBar() {
  const workspace = useRepoStore((state) => state.workspace);
  const theme = useSettingsStore((state) => state.theme);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const tabs = useEditorStore((state) => state.tabs);
  const activeId = useEditorStore((state) => state.activeId);
  const active = tabs.find((tab) => tab.id === activeId) ?? null;
  const activePath = active && active.kind === 'file' ? `${active.root.replace(/\/+$/, '')}/${active.path}` : '';
  // 没有打开文件时，标题栏中央显示当前项目全路径，而不是只显示项目名。
  const crumbText = activePath || workspace?.root || workspace?.path || '';
  const crumbRef = useRef<HTMLDivElement>(null);
  const [pathLabel, setPathLabel] = useState('');

  useLayoutEffect(() => {
    const node = crumbRef.current;
    if (!node) return;
    const render = () => {
      const style = getComputedStyle(node);
      const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const width = node.clientWidth - 24;
      setPathLabel(fitPath(crumbText, width, font));
    };
    render();
    const observer = new ResizeObserver(render);
    observer.observe(node);
    void document.fonts?.ready.then(render);
    return () => observer.disconnect();
  }, [crumbText]);

  useEffect(() => {
    if (!active?.dirty) return;
    const node = crumbRef.current;
    if (!node) return;
    const style = getComputedStyle(node);
    const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    setPathLabel(fitPath(crumbText, node.clientWidth - 24, font));
  }, [active?.dirty, crumbText]);

  return (
    <header className={`titlebar ${isTauri() ? 'tauri' : 'web'}`}>
      <div className="traffic">
        <span />
        <span />
        <span />
      </div>
      <div className="brandmark" data-tauri-drag-region>
        <BrandMark size={28} />
        <span>Gits</span>
      </div>
      <MenuBar inline />
      <div className="crumb" data-tauri-drag-region ref={crumbRef}>
        {crumbText ? (
          <span className="crumb-path" data-tip={crumbText} data-tauri-drag-region>
            {pathLabel}
            {activePath && active?.dirty && <span className="crumb-dot" aria-label="未保存" />}
          </span>
        ) : null}
      </div>
      <div className="tb-actions">
        <div className="theme-switch" role="group" aria-label="主题">
          <button
            className={`icon-btn ${theme === 'auto' ? 'on' : ''}`}
            title="跟随系统主题"
            aria-pressed={theme === 'auto'}
            onClick={() => setTheme('auto')}
          >
            <Icon name="monitor" />
          </button>
          <button
            className={`icon-btn ${theme === 'dark' ? 'on' : ''}`}
            title="深色主题"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
          >
            <Icon name="moon" />
          </button>
          <button
            className={`icon-btn ${theme === 'light' ? 'on' : ''}`}
            title="浅色主题"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
          >
            <Icon name="sun" />
          </button>
        </div>
      </div>
    </header>
  );
}
