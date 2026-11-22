import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { resetMockDb } from '@/services/mock';
import { resetSummaryMock } from '@/services/api/summary.mock';
import {
  useModalsStore,
  useProjectScopeStore,
  useSessionStore,
  useTaskBoardStore,
  useToastStore,
} from '@/stores';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  resetMockDb();
  resetSummaryMock();
  localStorage.clear();
  sessionStorage.clear();
  useSessionStore.getState().setSession(null);
  useModalsStore.getState().resetModals();
  useToastStore.getState().clearToasts();
  useProjectScopeStore.getState().resetScope();
  useTaskBoardStore.getState().resetTaskBoard();
});
