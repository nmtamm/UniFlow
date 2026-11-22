import type { Task } from '@/types';
import { Modal } from '@/components/modals';
import { ManageTask } from '@/features/notifications';

interface TaskManageModalProps {
  taskId: number;
  projectId: number;
  boardTask?: Task;
  focusFeedbackId?: number | null;
  onClose: () => void;
}

export function TaskManageModal({
  taskId,
  projectId,
  boardTask,
  focusFeedbackId,
  onClose,
}: TaskManageModalProps) {
  return (
    <Modal open onClose={onClose} icon="fileText" maxWidth={880} title="Task details">
      <ManageTask
        taskId={taskId}
        projectId={projectId}
        boardTask={boardTask}
        focusFeedbackId={focusFeedbackId ?? null}
        onClose={onClose}
      />
    </Modal>
  );
}
