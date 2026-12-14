import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installErrorLog } from './crash';
import { initDevice } from './device';
import { installOutbox } from './feedback/feedback';
import { ErrorBoundary } from './ErrorBoundary';
import './styles.css';

(globalThis as { __cuesketchBooted?: boolean }).__cuesketchBooted = true;
installErrorLog();
initDevice();
installOutbox();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
