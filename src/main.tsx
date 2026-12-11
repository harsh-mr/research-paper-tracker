import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/source-sans-3';
import '@fontsource-variable/source-serif-4';
import '@fontsource-variable/jetbrains-mono';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/components.css';
import './styles/editorial-deck.css';
import { App } from './App';
import { HintProvider } from './state/hints';

const revealTimer = (window as Window & { __qfRevealStaticTimer?: number }).__qfRevealStaticTimer;
if (revealTimer !== undefined) {
  window.clearTimeout(revealTimer);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HintProvider>
      <App />
    </HintProvider>
  </StrictMode>,
);
