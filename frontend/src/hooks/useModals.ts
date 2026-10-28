import { createContext, useContext } from 'react';
import type { ProjectId } from '@/types';

/** App-wide dialogs that several pages or features can open. */
export type ModalRequest =
  | { id: 'aiSummary' }
  | { id: 'checkIn' }
  | { id: 'taskDivision'; feedbackNote?: string }
  | { id: 'addProject'; confirmRolesFor?: ProjectId };

export interface ModalsContextValue {
  modal: ModalRequest | null;
  openModal: (request: ModalRequest) => void;
  closeModal: () => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
}

export const ModalsContext = createContext<ModalsContextValue | null>(null);

export function useModals(): ModalsContextValue {
  const value = useContext(ModalsContext);
  if (!value) throw new Error('useModals must be used inside ModalsProvider');
  return value;
}
