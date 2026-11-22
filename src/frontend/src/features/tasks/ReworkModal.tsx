import { useState } from 'react';
import { useTaskDetail } from '@/features/notifications';
import { useToast } from '@/hooks/useToast';
import { api } from '@/services/api';
import { deadlineWithOffset } from '@/services/api/inbox';
import { isTaskConflict, taskReworkEnabled } from '@/services/api/tasks';
import type { Task } from '@/types';
import { BoardRequestForm } from './BoardRequestForm';
import { useBoardRequest } from './useBoardRequest';
import { canRequestRework, type BoardViewer } from './logic';
import { useBoardRefresh } from './useBoard';

export function ReworkModal({
  task,
  tasks,
  viewer,
  onClose,
}: {
  task: Task;
  tasks: Task[];
  viewer: BoardViewer;
  onClose: () => void;
}) {
  const [feedback, setFeedback] = useState('');
  const [deadline, setDeadline] = useState('');
  // Keep the parent detail query active when the form is opened directly from a card.
  useTaskDetail(task.id, task.projectId);
  const { run, busy, error } = useBoardRequest('Could not request rework. Try again.');
  const refresh = useBoardRefresh(viewer.memberId);
  const showToast = useToast();
  const eligible =
    taskReworkEnabled() &&
    tasks.some(({ id, projectId }) => id === task.id && projectId === task.projectId) &&
    canRequestRework(task, viewer, tasks);

  const submit = () =>
    void run(async () => {
      const refreshParent = () => refresh(task.projectId, { taskIds: [task.id] });
      try {
        await api.tasks.requestRework(task.id, {
          feedback: feedback.trim(),
          due_date: deadlineWithOffset(deadline),
        });
      } catch (error) {
        if (isTaskConflict(error)) await refreshParent();
        throw error;
      }
      await refreshParent();
      showToast('Rework task created.', 'success');
      onClose();
    });

  return (
    <BoardRequestForm
      busy={busy}
      error={error}
      title="Request rework"
      subtitle={task.title}
      icon="rotateCcw"
      action="Create rework task"
      disabled={!eligible || !feedback.trim()}
      onClose={onClose}
      onSubmit={submit}
    >
      <label className="flex flex-col gap-1">
        <span className="field-label">Reason for rework</span>
        <textarea
          required
          rows={4}
          value={feedback}
          onChange={(event) => setFeedback(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="field-label">Deadline (optional)</span>
        <input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} />
      </label>
      {!eligible && (
        <p role="status" className="text-sm text-muted">
          This task is no longer eligible for rework.
        </p>
      )}
    </BoardRequestForm>
  );
}
