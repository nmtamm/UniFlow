import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { AiSummaryModal, TaskDivisionModal } from '@/features/extraction';
import { CheckInModal, NotificationsDrawer } from '@/features/notifications';
import { AddProjectModal } from '@/features/projects';
import { ModalsContext, type ModalRequest } from '@/hooks/useModals';

/** Holds the app-wide dialogs and renders whichever is open. Used inside the signed-in shell. */
export function ModalsProvider({ children }: { children: ReactNode }) {
  const [modal, setModal] = useState<ModalRequest | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const openModal = useCallback((request: ModalRequest) => {
    setDrawerOpen(false);
    setModal(request);
  }, []);
  const closeModal = useCallback(() => setModal(null), []);

  const value = useMemo(
    () => ({ modal, openModal, closeModal, drawerOpen, setDrawerOpen }),
    [modal, openModal, closeModal, drawerOpen],
  );

  return (
    <ModalsContext.Provider value={value}>
      {children}
      <NotificationsDrawer />
      {modal?.id === 'aiSummary' && <AiSummaryModal onClose={closeModal} />}
      {modal?.id === 'checkIn' && <CheckInModal onClose={closeModal} />}
      {modal?.id === 'taskDivision' && (
        <TaskDivisionModal onClose={closeModal} feedbackNote={modal.feedbackNote} />
      )}
      {modal?.id === 'addProject' && (
        <AddProjectModal onClose={closeModal} confirmRolesFor={modal.confirmRolesFor} />
      )}
    </ModalsContext.Provider>
  );
}
