import { describe, expect, it } from 'vitest';
import {
  useModalsStore,
  useProjectScopeStore,
  useSessionStore,
  useTaskBoardStore,
  useToastStore,
} from './index';
import type { Member, Session } from '@/types';

const mockMember: Member = {
  id: 'm1',
  name: 'Test Member',
  fullName: 'Test Member Full',
  email: 'test@example.com',
  handle: '@test',
  initials: 'TM',
  avatarColor: '#123456',
  focus: 'Dev',
  skills: ['TypeScript'],
  strongPurposes: [],
  velocity: 90,
  skillFit: 95,
  defaultRole: 'member',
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

    useModalsStore.getState().openModal({ id: 'aiSummary' });
    expect(useModalsStore.getState().modal).toEqual({ id: 'aiSummary' });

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

  it('manages project scope state', () => {
    expect(useProjectScopeStore.getState().chosenScope).toBeNull();

    useProjectScopeStore.getState().setScope('CS300_Project');
    expect(useProjectScopeStore.getState().chosenScope).toBe('CS300_Project');

    useProjectScopeStore.getState().setScope('ALL');
    expect(useProjectScopeStore.getState().chosenScope).toBe('ALL');
  });

  it('manages task board filters, grouping, and optimistic DnD status', () => {
    useTaskBoardStore.getState().setGroupBy('time');
    expect(useTaskBoardStore.getState().groupBy).toBe('time');

    useTaskBoardStore.getState().setFilters((f) => ({ ...f, status: 'in_progress' }));
    expect(useTaskBoardStore.getState().filters.status).toBe('in_progress');

    useTaskBoardStore.getState().setOptimisticTaskStatus('TASK-1', 'done');
    expect(useTaskBoardStore.getState().optimisticTasks['TASK-1']).toBe('done');

    useTaskBoardStore.getState().revertOptimisticTaskStatus('TASK-1');
    expect(useTaskBoardStore.getState().optimisticTasks['TASK-1']).toBeUndefined();
  });
});
