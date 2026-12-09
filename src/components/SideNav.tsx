import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { MANUAL_GROUPS } from '@/lib/manual';

const SETTINGS_SECTIONS = [
  { id: 'settings-appearance', label: '外观' },
  { id: 'settings-editor', label: '编辑器' },
  { id: 'settings-sync', label: 'Git 同步' },
  { id: 'settings-identity', label: '提交身份' },
  { id: 'settings-worktree', label: '工作区' },
  { id: 'settings-danger', label: '安全策略' },
  { id: 'settings-about', label: '关于 Gits' },
];

function jump(id: string) {
  const target = document.getElementById(id);
  if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function SettingsNav() {
  return (
    <aside className="side settings-nav settings-nav-list">
      <div className="side-scroll">
        {SETTINGS_SECTIONS.map((section) => (
          <button key={section.id} className="side-nav-row" onClick={() => jump(section.id)}>
            {section.label}
          </button>
        ))}
      </div>
    </aside>
  );
}

export function ManualNav() {
  const [openGroups, setOpenGroups] = useState<string[]>(() => (
    MANUAL_GROUPS.length > 0 ? [MANUAL_GROUPS[0].id] : []
  ));

  const toggleGroup = (id: string) => {
    const isOpen = openGroups.includes(id);
    setOpenGroups((current) => (
      isOpen ? current.filter((item) => item !== id) : [...current, id]
    ));
    if (!isOpen) {
      const group = MANUAL_GROUPS.find((item) => item.id === id);
      if (group?.sections[0]) jump(group.sections[0].id);
    }
  };

  return (
    <aside className="side settings-nav manual-nav">
      <div className="side-head"><span>命令分组</span></div>
      <div className="side-scroll">
        {MANUAL_GROUPS.map((group) => {
          const isOpen = openGroups.includes(group.id);
          const hasChildren = group.sections.length > 1;
          return (
            <div className="manual-nav-group" key={group.id}>
              <button
                className={`side-nav-row manual-nav-root${isOpen ? ' open' : ''}`}
                onClick={() => (hasChildren ? toggleGroup(group.id) : jump(group.id))}
                aria-expanded={hasChildren ? isOpen : undefined}
              >
                {hasChildren && <Icon name={isOpen ? 'chevDown' : 'chev'} size={14} />}
                <span>{group.title}</span>
                <span className="manual-nav-count">{group.sections.reduce((sum, section) => sum + section.rows.length, 0)}</span>
              </button>
              {hasChildren && isOpen && (
                <div className="manual-nav-children">
                  {group.sections.map((section) => (
                    <button
                      key={section.id}
                      className="side-nav-row manual-nav-sub"
                      onClick={() => jump(section.id)}
                    >
                      {section.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
