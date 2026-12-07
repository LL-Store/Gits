import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/App';
import { applyTheme } from '@/lib/theme';
import { useSettingsStore } from '@/stores/settings';
import '@/styles/app.css';

applyTheme(useSettingsStore.getState().theme);

const root = document.getElementById('root');
if (!root) throw new Error('缺少 #root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
