import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { useSettingsStore } from '@/stores/settings';
import { useUiStore } from '@/stores/ui';

export function OperationLogPanel() {
  const commands = useUiStore((state) => state.commands);
  const clearCommands = useUiStore((state) => state.clearCommands);
  const auxOpen = useUiStore((state) => state.auxOpen);
  const setAuxOpen = useUiStore((state) => state.setAuxOpen);
  const showToast = useUiStore((state) => state.showToast);
  const showNotes = useSettingsStore((state) => state.commandNotes);
  const [expanded, setExpanded] = useState<string[]>([]);
  const toggle = (id: string) =>
    setExpanded((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );

  if (!auxOpen) {
    return (
      <button className="aux-rail" onClick={() => setAuxOpen(true)} title="展开操作日志">
        <Icon name="terminal" size={17} />
        {commands.length > 0 && <span className="aux-rail-count">{commands.length > 99 ? '99+' : commands.length}</span>}
      </button>
    );
  }

  return (
    <aside className="aux-panel" aria-label="操作日志">
      <div className="aux-head">
        <Icon name="terminal" size={14} />
        <span>操作日志</span>
        <span className="aux-count">{commands.length}</span>
        <span className="grow" />
        {commands.length > 0 && (
          <button className="link-btn aux-clear" onClick={clearCommands}>清空</button>
        )}
        <button className="icon-btn" title="收起操作日志" onClick={() => setAuxOpen(false)}>
          <Icon name="chev" size={15} />
        </button>
      </div>
      <div className="aux-sub">实际执行的 git 命令与中文解释</div>
      <div className="aux-scroll">
        {commands.length === 0 ? (
          <div className="aux-empty">
            <Icon name="terminal" size={26} />
            <b>还没有操作记录</b>
            <p>刷新状态、切换分支、合并或查看差异后，命令会出现在这里。</p>
          </div>
        ) : (
          commands.map((command) => (
            <article
              className={`aux-row ${command.status}${command.danger ? ' danger' : ''}${
                expanded.includes(command.id) ? ' expanded' : ''
              }`}
              key={command.id}
            >
              <div className="aux-row-top">
                <span className={`aux-dot ${command.status}`} />
                <code title="点击展开 / 收起完整命令" onClick={() => toggle(command.id)}>
                  {command.command}
                </code>
                <span className="aux-time">{command.time}</span>
                <button
                  className="icon-btn aux-copy"
                  title="复制命令"
                  onClick={() => {
                    void navigator.clipboard?.writeText(command.command);
                    showToast('已复制命令', 'ok');
                  }}
                >
                  <Icon name="copy" size={12} />
                </button>
              </div>
              {showNotes && command.note && <div className="aux-note">{command.note}</div>}
              {command.detail && <pre className="aux-detail">{command.detail}</pre>}
              {command.status === 'fail' && <div className="aux-fail">失败</div>}
            </article>
          ))
        )}
      </div>
    </aside>
  );
}
