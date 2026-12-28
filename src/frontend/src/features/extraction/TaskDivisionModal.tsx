import { Modal } from '@/components/modals';
import { Avatar, Button, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import { useConfirmAll } from './useExtractionCommands';
import { useScopeMembers } from '@/hooks/useWorkspace';
import { useQuery } from '@tanstack/react-query';
interface TaskDivisionModalProps {
  onClose: () => void;
}

/** Manager reviews and allocates AI-proposed tasks. */
export function TaskDivisionModal({ onClose }: TaskDivisionModalProps) {
  const { isManager } = useRole();
  const confirmAll = useConfirmAll();

  return (
    <Modal
      open
      onClose={onClose}
      icon="star"
      iconStyle="solid"
      maxWidth={860}
      title="AI task division & capability assessment"
      badge={
        <Tag tone="klein">
          Manager allocation view
        </Tag>
      }
      subtitle="Review AI-proposed task assignments and adjust allocations before syncing to the task board."
      footer={
        <div className="row">
          <Button onClick={onClose}>Close</Button>
          {isManager && (
            <Button variant="dark" onClick={() => confirmAll(onClose)}>
              Approve & sync to task board
            </Button>
          )}
        </div>
      }
    >
      {isManager ? (
        <AllocationView />
      ) : (
        <div className="callout">
          Only project managers can access task allocation.
        </div>
      )}
    </Modal>
  );
}

function AllocationView() {
  const members = useScopeMembers();
  const { member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds, scope } = useProjectScope(user_id);
  const { data: boardTasks = [] } = useQuery({
    queryKey: queryKeys.tasks,
    queryFn: () => api.tasks.listTasks(user_id, Number(scope)),
  });

  const activeLoad = (memberId: number) =>
    boardTasks.filter(
      (t) =>
        t.assigneeId === memberId &&
        projectIds.includes(t.projectId) &&
        !t.isPersonal &&
        t.status !== 'done',
    ).length;

  return (
    <div className="stack">
      <div className="callout row-between">
        <div style={{ flex: 1, minWidth: 260 }}>
          <strong>Manager allocation view (Mode 1):</strong> Review each member's current active task load before approving candidates. Skill scores are only available when the backend supplies them.
        </div>
      </div>

      <div className="capability-grid">
        {members.map((m) => (
          <div key={m.id} className="capability-card">
            <div className="cap-name">
              <Avatar member={m} />
              <span>
                {m.name}
              </span>
            </div>
            <div className="cap-velocity">
              <span style={{ color: 'var(--primary)' }}>{activeLoad(m.id)} active tasks</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}