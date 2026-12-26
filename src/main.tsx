import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {
  clearAllBrowserCaches,
  startBuildVersionWatcher,
  syncBuildCaches,
} from './utils/buildSync';

if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}

syncBuildCaches();

createRoot(document.getElementById('root')!).render(<App />);

void clearAllBrowserCaches();
startBuildVersionWatcher();
