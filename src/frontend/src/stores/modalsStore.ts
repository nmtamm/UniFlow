import { create } from 'zustand';
import type { ProjectId } from '@/types';

export type ModalRequest =
  | { id: 'aiSummary' }
  | { id: 'checkIn'; taskId?: number }
  | { id: 'projectInvitations'; notificationIds: number[] }
  | { id: 'taskDivision'; feedbackNote?: string }
  | { id: 'addProject'; confirmRolesFor?: ProjectId }
  // Raised by useAiQuotaWatch when a project's own AI keys run out of quota.
  | { id: 'aiLimitsReset'; projectId: ProjectId };

export interface ModalsState {
  modal: ModalRequest | null;
  drawerOpen: boolean;
  reworkReviews: Record<number, string>;
  openModal: (request: ModalRequest) => void;
  closeModal: () => void;
  setDrawerOpen: (open: boolean) => void;
  setReworkReview: (taskId: number, review: string) => void;
  clearReworkReview: (taskId: number) => void;
  resetModals: () => void;
}

export const useModalsStore = create<ModalsState>((set) => ({
  modal: null,
  drawerOpen: false,
  reworkReviews: {},
  openModal: (request) => set({ drawerOpen: false, modal: request }),
  closeModal: () => set({ modal: null }),
  setDrawerOpen: (open) => set({ drawerOpen: open }),
  setReworkReview: (taskId, review) =>
    set((state) => ({
      reworkReviews: { ...state.reworkReviews, [taskId]: review },
    })),
  clearReworkReview: (taskId) =>
    set((state) => {
      if (!(taskId in state.reworkReviews)) return state;
      const next = { ...state.reworkReviews };
      delete next[taskId];
      return { reworkReviews: next };
    }),
  resetModals: () => set({ modal: null, drawerOpen: false, reworkReviews: {} }),
}));
