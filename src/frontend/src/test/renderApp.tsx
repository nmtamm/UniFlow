import { render } from '@testing-library/react';
import { MemoryRouter, useRoutes } from 'react-router-dom';
import { createQueryClient } from '@/app/queryClient';
import { AppProviders } from '@/app/providers/AppProviders';
import { routes } from '@/app/router/routes';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSessionStore } from '@/stores/sessionStore';
import type { Role, Session } from '@/types';
import { db } from '@/services/mock';

const DEMO: Record<Role, string> = { manager: 'u_tam', member: 'u_anh' };

/** Renders the whole app at `path`, optionally already signed in. */
export function renderApp(path: string, signedInAs?: Role | Session) {
  useProjectScopeStore.getState().resetScope();
  if (signedInAs) {
    const session: Session =
      typeof signedInAs === 'string'
        ? { role: signedInAs, member: db.members.find((m) => m.id === DEMO[signedInAs])! }
        : signedInAs;
    localStorage.setItem('uniflow.session', JSON.stringify(session));
    useSessionStore.getState().setSession(session);
  } else {
    useSessionStore.getState().syncFromStorage();
  }
  return render(
    <AppProviders queryClient={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

// A plain MemoryRouter avoids jsdom's fetch Request, which the data router needs.
function AppRoutes() {
  return useRoutes(routes);
}
