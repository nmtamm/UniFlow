import { create } from 'zustand';
import type { ProjectId } from '@/types';

export type ModalRequest =
  | { id: 'aiSummary' }
  | { id: 'checkIn'; reminderId?: number }
  | { id: 'taskDivision'; feedbackNote?: string }
  | { id: 'addProject'; confirmRolesFor?: ProjectId };

export interface ModalsState {
  modal: ModalRequest | null;
  drawerOpen: boolean;
  openModal: (request: ModalRequest) => void;
  closeModal: () => void;
  setDrawerOpen: (open: boolean) => void;
  resetModals: () => void;
}

export const useModalsStore = create<ModalsState>((set) => ({
  modal: null,
  drawerOpen: false,
  openModal: (request) => set({ drawerOpen: false, modal: request }),
  closeModal: () => set({ modal: null }),
  setDrawerOpen: (open) => set({ drawerOpen: open }),
  resetModals: () => set({ modal: null, drawerOpen: false }),
}));
