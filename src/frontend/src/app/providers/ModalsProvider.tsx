import type { ReactNode } from 'react';
import { AiSummaryModal, TaskDivisionModal } from '@/features/extraction';
import { CheckInModal, InvitationPrompt, NotificationsDrawer } from '@/features/notifications';
import { AddProjectModal } from '@/features/projects';
import { AiLimitsResetModal, useAiQuotaWatch } from '@/features/project-settings';
import { useSession } from '@/hooks/useSession';
import { useModalsStore } from '@/stores/modalsStore';

/** Holds the app-wide dialogs and renders whichever is open (powered by Zustand useModalsStore). */
export function ModalsProvider({ children }: { children: ReactNode }) {
  const modal = useModalsStore((s) => s.modal);
  const closeModal = useModalsStore((s) => s.closeModal);
  const { session } = useSession();

  return (
    <>
      {/* Needs a signed-in session to know the project and the role, so it is a child. */}
      {session && <AiQuotaWatch />}
      {children}
      <NotificationsDrawer />
      {session && <InvitationPrompt key={session.member.id} />}
      {modal?.id === 'aiSummary' && <AiSummaryModal onClose={closeModal} />}
      {modal?.id === 'checkIn' && <CheckInModal onClose={closeModal} taskId={modal.taskId} />}
      {modal?.id === 'taskDivision' && <TaskDivisionModal onClose={closeModal} />}
      {modal?.id === 'addProject' && (
        <AddProjectModal onClose={closeModal} confirmRolesFor={modal.confirmRolesFor} />
      )}
      {modal?.id === 'aiLimitsReset' && (
        <AiLimitsResetModal onClose={closeModal} projectId={modal.projectId} />
      )}
    </>
  );
}

/** Polls the project's AI keys and opens the reset dialog; renders nothing itself. */
function AiQuotaWatch() {
  useAiQuotaWatch();
  return null;
}
