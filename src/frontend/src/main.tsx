import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/tailwind.css';
import './styles/global.css';
import { App } from './app/App';
import { useSessionStore } from './stores/sessionStore';
import { members } from './services/mock/data';
import { installPrototypeMockAdapter, PROTOTYPE_MANAGER } from './services/mock/prototypeAdapter';

if (
  typeof window !== 'undefined' &&
  (window.location.protocol === 'file:' || import.meta.env.VITE_ROUTER_MODE === 'hash')
) {
  if (window.location.protocol === 'file:') {
    installPrototypeMockAdapter();
  }
  const state = useSessionStore.getState();
  if (!state.session && !/^#\/(login|register|logged-out)/.test(window.location.hash)) {
    state.signIn({
      member: window.location.protocol === 'file:' ? PROTOTYPE_MANAGER : members[0],
      role: 'manager',
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
