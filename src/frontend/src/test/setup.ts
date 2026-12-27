import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { resetMockDb } from '@/services/mock';
import { resetProjectApiKeyMock } from '@/services/api/projectApiKey.mock';
import { resetProjectSettingsMock } from '@/services/api/projectSettings.mock';
import { resetRemindersMock } from '@/services/api/reminders.mock';
import { resetSummaryMock } from '@/services/api/summary.mock';
import {
  useModalsStore,
  useProjectScopeStore,
  useSessionStore,
  useTaskBoardStore,
  useToastStore,
} from '@/stores';

if (typeof Element !== 'undefined') {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
}

afterEach(() => {
  try {
    cleanup();
  } finally {
    vi.unstubAllEnvs();
    resetMockDb();
    resetSummaryMock();
    resetRemindersMock();
    resetProjectSettingsMock();
    resetProjectApiKeyMock();
    localStorage.clear();
    sessionStorage.clear();
    useSessionStore.getState().setSession(null);
    useModalsStore.getState().resetModals();
    useToastStore.getState().clearToasts();
    useProjectScopeStore.getState().resetScope();
    useTaskBoardStore.getState().resetTaskBoard();
  }
});
