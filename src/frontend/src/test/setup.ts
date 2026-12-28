import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { resetMockDb } from '@/test/fixtures/mock';
import { resetProjectApiKeyMock } from '@/test/fixtures/projectApiKey.mock';
import { resetProjectSettingsMock } from '@/test/fixtures/projectSettings.mock';
import { resetRemindersMock } from '@/test/fixtures/reminders.mock';
import { resetSummaryMock } from '@/test/fixtures/summary.mock';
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
