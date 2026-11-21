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
  setFilters: (updater: BoardFilters | ((prev: BoardFilters) => BoardFilters)) => void;
  setGroupBy: (groupBy: GroupBy) => void;
  resetTaskBoard: () => void;
}

export const useTaskBoardStore = create<TaskBoardState>((set) => ({
  filters: DEFAULT_FILTERS,
  groupBy: 'none',
  setFilters: (updater) =>
    set((state) => ({
      filters: typeof updater === 'function' ? updater(state.filters) : updater,
    })),
  setGroupBy: (groupBy) => set({ groupBy }),
  resetTaskBoard: () =>
    set({
      filters: DEFAULT_FILTERS,
      groupBy: 'none',
    }),
}));
