import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App.tsx';
import { AppProvider } from './state.tsx';

// OBS-оверлей должен быть прозрачным с первого кадра, а не после эффекта React.
if (window.location.pathname === '/overlay') document.documentElement.classList.add('isStreamOverlay');

const container = document.getElementById('root');
if (!container) throw new Error('Не найден #root');

createRoot(container).render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);
