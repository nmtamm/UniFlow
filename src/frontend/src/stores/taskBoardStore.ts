import { create } from 'zustand';
import type { TaskStatus } from '@/types';

export type GroupBy = 'none' | 'time' | 'purpose';

export interface BoardFilters {
  assigneeId: number | 'ALL';
  status: TaskStatus | 'ALL';
  sprint: string;
}

export const DEFAULT_FILTERS: BoardFilters = {
  assigneeId: 'ALL',
  status: 'ALL',
  sprint: 'ALL',
};

export interface TaskBoardState {
  filters: BoardFilters;
  groupBy: GroupBy;
  optimisticTasks: Record<string, TaskStatus>;
  setFilters: (updater: BoardFilters | ((prev: BoardFilters) => BoardFilters)) => void;
  setGroupBy: (groupBy: GroupBy) => void;
  setOptimisticTaskStatus: (taskId: number, status: TaskStatus) => void;
  revertOptimisticTaskStatus: (taskId: number) => void;
  resetTaskBoard: () => void;
}

export const useTaskBoardStore = create<TaskBoardState>((set) => ({
  filters: DEFAULT_FILTERS,
  groupBy: 'none',
  optimisticTasks: {},
  setFilters: (updater) =>
    set((state) => ({
      filters: typeof updater === 'function' ? updater(state.filters) : updater,
    })),
  setGroupBy: (groupBy) => set({ groupBy }),
  setOptimisticTaskStatus: (taskId, status) =>
    set((state) => ({
      optimisticTasks: { ...state.optimisticTasks, [taskId]: status },
    })),
  revertOptimisticTaskStatus: (taskId) =>
    set((state) => {
      const next = { ...state.optimisticTasks };
      delete next[taskId];
      return { optimisticTasks: next };
    }),
  resetTaskBoard: () =>
    set({
      filters: DEFAULT_FILTERS,
      groupBy: 'none',
      optimisticTasks: {},
    }),
}));
