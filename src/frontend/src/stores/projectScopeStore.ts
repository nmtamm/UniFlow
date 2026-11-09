import { create } from 'zustand';
import type { ProjectScope } from '@/types';

export interface ProjectScopeState {
  chosenScope: ProjectScope | null;
  setScope: (scope: ProjectScope) => void;
  resetScope: () => void;
}

export const useProjectScopeStore = create<ProjectScopeState>((set) => ({
  chosenScope: null,
  setScope: (scope) => set({ chosenScope: scope }),
  resetScope: () => set({ chosenScope: null }),
}));
