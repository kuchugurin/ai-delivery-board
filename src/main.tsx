// Entry point: styles, theme and language before the first frame, then the app.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { applyTheme } from './design-system';
import { App } from './app/App';
import { setLangResolver } from './i18n';
import type { Lang } from './i18n';
import { rememberLang, storedLang } from './shell/lang';
import { storedTheme } from './shell/theme';

let current: Lang = storedLang();
setLangResolver(() => current);
document.documentElement.lang = current;
applyTheme(storedTheme());

const rootEl = document.getElementById('kanban-root');
if (!rootEl) throw new Error('There is no #kanban-root element');

/** The key rebuilds the whole page in the new language: texts are plain function calls, not subscriptions. */
function Root() {
  const [lang, setLang] = useState(current);
  const change = (next: Lang) => {
    current = next;
    rememberLang(next);
    document.documentElement.lang = next;
    setLang(next);
  };
  return <App key={lang} onLang={change} />;
}

createRoot(rootEl).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
