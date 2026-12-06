import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './i18n';
import './styles/tokens.css';
import './styles/global.css';
import './styles/components.css';
import './styles/layout.css';
import { App } from './app/App';
import { syncServerClock } from './lib/time/serverClock';
import { installStaleBuildHandler } from './lib/staleBuild';

installStaleBuildHandler();

void syncServerClock();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
