import type { Task } from '@/types';
import { Modal } from '@/components/modals';
import { ManageTask } from '@/features/notifications';

interface TaskManageModalProps {
  taskId: number;
  projectId: number;
  boardTask?: Task;
  focusFeedbackId?: number | null;
  open?: boolean;
  onDelete?: (task: Task) => void;
  onClose: () => void;
}

export function TaskManageModal({
  taskId,
  projectId,
  boardTask,
  focusFeedbackId,
  open = true,
  onDelete,
  onClose,
}: TaskManageModalProps) {
  return (
    <Modal open={open} onClose={onClose} icon="fileText" maxWidth={880} title="Task details">
      <ManageTask
        taskId={taskId}
        projectId={projectId}
        boardTask={boardTask}
        focusFeedbackId={focusFeedbackId ?? null}
        onDelete={onDelete}
        onClose={onClose}
      />
    </Modal>
  );
}
