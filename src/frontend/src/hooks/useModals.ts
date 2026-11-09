import { useModalsStore, type ModalRequest } from '@/stores/modalsStore';
export type { ModalRequest };

export interface ModalsContextValue {
  modal: ModalRequest | null;
  openModal: (request: ModalRequest) => void;
  closeModal: () => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
}

export function useModals(): ModalsContextValue {
  const modal = useModalsStore((s) => s.modal);
  const openModal = useModalsStore((s) => s.openModal);
  const closeModal = useModalsStore((s) => s.closeModal);
  const drawerOpen = useModalsStore((s) => s.drawerOpen);
  const setDrawerOpen = useModalsStore((s) => s.setDrawerOpen);
  return { modal, openModal, closeModal, drawerOpen, setDrawerOpen };
}
