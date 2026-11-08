import { Modal } from '@/components/modals';
import { ManageTask, useTaskDetail } from '@/features/notifications';

interface TaskManageModalProps {
  taskId: string;
  focusFeedbackId?: string | null;
  onClose: () => void;
}

export function TaskManageModal({ taskId, focusFeedbackId, onClose }: TaskManageModalProps) {
  const { data } = useTaskDetail(taskId);

  return (
    <Modal
      open
      onClose={onClose}
      icon="fileText"
      maxWidth={880}
      title="Task details"
      subtitle={data ? `${data.task.id} in ${data.task.projectId}` : undefined}
    >
      <ManageTask taskId={taskId} focusFeedbackId={focusFeedbackId ?? null} onClose={onClose} />
    </Modal>
  );
}
