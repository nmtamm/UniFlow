import type { ReactNode } from 'react';
import { AiSummaryModal, TaskDivisionModal } from '@/features/extraction';
import { CheckInModal, NotificationsDrawer } from '@/features/notifications';
import { AddProjectModal } from '@/features/projects';
import { useModalsStore } from '@/stores/modalsStore';

/** Holds the app-wide dialogs and renders whichever is open (powered by Zustand useModalsStore). */
export function ModalsProvider({ children }: { children: ReactNode }) {
  const modal = useModalsStore((s) => s.modal);
  const closeModal = useModalsStore((s) => s.closeModal);

  return (
    <>
      {children}
      <NotificationsDrawer />
      {modal?.id === 'aiSummary' && <AiSummaryModal onClose={closeModal} />}
      {modal?.id === 'checkIn' && (
        <CheckInModal onClose={closeModal} reminderId={modal.reminderId} />
      )}
      {modal?.id === 'taskDivision' && (
        <TaskDivisionModal onClose={closeModal} />
      )}
      {modal?.id === 'addProject' && (
        <AddProjectModal onClose={closeModal} confirmRolesFor={modal.confirmRolesFor} />
      )}
    </>
  );
}
