import { Modal } from '@/components/modals';
import { Avatar, Button, EmptyState, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useMemberLookup, useScopeMembers } from '@/hooks/useWorkspace';
import { api, queryKeys } from '@/services/api';
import { useConfirmAll } from './useExtractionCommands';
import { useExtractedTaskActions, useVisibleExtractedTasks } from './useExtraction';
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
  const memberOf = useMemberLookup();
  const { member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds, scope } = useProjectScope(user_id);
  const { tasks } = useVisibleExtractedTasks();
  const { setAssignee } = useExtractedTaskActions();
  const { data: boardTasks = [] } = useQuery({
    queryKey: queryKeys.tasks,
    queryFn: () => api.tasks.listTasks(user_id, Number(scope)),
  });
  const proposals = tasks.filter((t) => !t.confirmed);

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
          <strong>Manager allocation view (Mode 1):</strong> The LLM evaluated each member's skill
          tags, past velocity, and active load to propose a task division. Click{' '}
          <strong>Auto-assign all by skill fit</strong> or adjust individual assignees below.
        </div>
      </div>

      <div className="capability-grid">
        {members.map((m) => (
          <div key={m.id} className="capability-card">
            <div className="cap-name">
              <Avatar member={m} />
              <span>
                {m.name} {(m as any).focus ? `(${(m as any).focus})` : ''}
              </span>
              <span className="cap-score">{(m as any).skillFit ?? 100}% match</span>
            </div>
            <div className="row" style={{ gap: 4 }}>
              {((m as any).skills ?? []).map((skill: string) => (
                <span key={skill} className="cap-skill">
                  {skill}
                </span>
              ))}
            </div>
            <div className="cap-velocity">
              <span>Velocity: {(m as any).velocity ?? 100}%</span>
              <span style={{ color: 'var(--primary)' }}>{activeLoad(m.id)} active tasks</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}