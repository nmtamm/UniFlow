import { describe, expect, it, vi } from 'vitest';
import {
  useModalsStore,
  useProjectScopeStore,
  useSessionStore,
  useTaskBoardStore,
  useToastStore,
} from './index';
import type { Member, Session } from '@/types';

const mockMember: Member = {
  id: 1,
  name: 'Test Member',
  fullName: 'Test Member Full',
  initials: 'TM',
  avatarColor: '#123456',
};

const mockSession: Session = {
  role: 'member',
  member: mockMember,
};

describe('Zustand Client State Stores', () => {
  it('manages session state with signIn and signOut', () => {
    useSessionStore.getState().signIn(mockSession);
    expect(useSessionStore.getState().session).toEqual(mockSession);

    useSessionStore.getState().signOut();
    expect(useSessionStore.getState().session).toBeNull();
  });

  it('manages modal and drawer state', () => {
    expect(useModalsStore.getState().modal).toBeNull();
    expect(useModalsStore.getState().drawerOpen).toBe(false);

    useModalsStore.getState().openModal({ id: 'taskDivision' });
    expect(useModalsStore.getState().modal).toEqual({ id: 'taskDivision' });

    useModalsStore.getState().setDrawerOpen(true);
    expect(useModalsStore.getState().drawerOpen).toBe(true);

    useModalsStore.getState().closeModal();
    expect(useModalsStore.getState().modal).toBeNull();
  });

  it('manages toast notifications', () => {
    useToastStore.getState().showToast('Test notification', 'success');
    const toasts = useToastStore.getState().toasts;
    expect(toasts.length).toBe(1);
    expect(toasts[0].message).toBe('Test notification');
    expect(toasts[0].type).toBe('success');

    useToastStore.getState().clearToasts();
    expect(useToastStore.getState().toasts.length).toBe(0);
  });

  it('marks a toast as leaving on closeToast and removes it after the fade delay', () => {
    vi.useFakeTimers();
    try {
      useToastStore.getState().clearToasts();
      useToastStore.getState().showToast('Manual dismiss test', 'info');
      const [toast] = useToastStore.getState().toasts;
      expect(toast.leaving).toBe(false);

      useToastStore.getState().closeToast(toast.id);
      expect(useToastStore.getState().toasts[0]?.leaving).toBe(true);

      // Calling closeToast again while already leaving should be a no-op.
      useToastStore.getState().closeToast(toast.id);
      expect(useToastStore.getState().toasts).toHaveLength(1);

      vi.advanceTimersByTime(220);
      expect(useToastStore.getState().toasts).toHaveLength(0);
    } finally {
      useToastStore.getState().clearToasts();
      vi.useRealTimers();
    }
  });

  it('manages project scope state', () => {
    expect(useProjectScopeStore.getState().chosenScope).toBeNull();

    useProjectScopeStore.getState().setScope(1);
    expect(useProjectScopeStore.getState().chosenScope).toBe(1);

    useProjectScopeStore.getState().setScope('ALL');
    expect(useProjectScopeStore.getState().chosenScope).toBe('ALL');
  });

  it('manages task board filters and grouping', () => {
    useTaskBoardStore.getState().setGroupBy('sprint');
    expect(useTaskBoardStore.getState().groupBy).toBe('sprint');

    useTaskBoardStore.getState().setFilters((f) => ({ ...f, status: 'on-going' }));
    expect(useTaskBoardStore.getState().filters.status).toBe('on-going');
  });
});
