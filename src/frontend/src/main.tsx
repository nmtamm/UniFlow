import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/tailwind.css';
import './styles/global.css';
import { App } from './app/App';
import { useSessionStore } from './stores/sessionStore';
import { demoAccounts, demoToken } from './services/demo/backend';
import { installDemoBackend } from './services/demo/install';
import { demoBackendEnabled } from './services/apiMode';

if (demoBackendEnabled()) installDemoBackend();
if (import.meta.env.MODE === 'prototype') {
  const state = useSessionStore.getState();
  if (
    !state.session &&
    !/^#\/(login|register)(?:[/?]|$)/.test(window.location.hash)
  ) {
    const member = demoAccounts[0];
    state.signIn({ member, role: 'manager', token: demoToken(member.id) });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
