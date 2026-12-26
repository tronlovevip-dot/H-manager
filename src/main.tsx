import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { applyDevicePerformanceModeAttribute } from './utils/devicePerformanceMode.ts';
import './index.css';

applyDevicePerformanceModeAttribute();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
