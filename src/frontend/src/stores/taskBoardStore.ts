import { create } from 'zustand';
import type { TaskStatus } from '@/types';

export type GroupBy = 'none' | 'purpose' | 'sprint';

export interface BoardFilters {
  assigneeId: number | 'ALL' | 'PROJECT';
  status: TaskStatus | 'ALL';
  sprint: string;
}

type BoardViewFilters = Pick<BoardFilters, 'status' | 'sprint'>;

const DEFAULT_VIEW_FILTERS: BoardViewFilters = {
  status: 'ALL',
  sprint: 'ALL',
};

export const DEFAULT_FILTERS: BoardFilters = { ...DEFAULT_VIEW_FILTERS, assigneeId: 'ALL' };

export interface TaskBoardState {
  filters: BoardViewFilters;
  groupBy: GroupBy;
  setFilters: (updater: BoardViewFilters | ((prev: BoardViewFilters) => BoardViewFilters)) => void;
  setGroupBy: (groupBy: GroupBy) => void;
  resetTaskBoard: () => void;
}

export const useTaskBoardStore = create<TaskBoardState>((set) => ({
  filters: DEFAULT_VIEW_FILTERS,
  groupBy: 'none',
  setFilters: (updater) =>
    set((state) => ({
      filters: typeof updater === 'function' ? updater(state.filters) : updater,
    })),
  setGroupBy: (groupBy) => set({ groupBy }),
  resetTaskBoard: () =>
    set({
      filters: DEFAULT_VIEW_FILTERS,
      groupBy: 'none',
    }),
}));
