import { Topbar } from '@/components/layout';
import {
  AiSummaryButton,
  AutoAssignButton,
  ConfirmAllButton,
  ExtractedTaskList,
  FetchMessagesButton,
  SummaryCard,
  TaskDivisionButton,
} from '@/features/extraction';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';

export function ExtractionPage() {
  const { isManager, member } = useRole();
  const { activeProject, label } = useProjectScope();
  return (
    <div className="page">
      <Topbar
        title="Task extraction"
        subtitle={activeProject ? `${activeProject.name} / ${activeProject.channel}` : label}
        badge={
          isManager
            ? { text: 'Manager view · All extracted tasks & allocation', tone: 'klein' }
            : { text: `Member view · Assigned to you (${member.name})`, tone: 'green' }
        }
        actions={
          isManager ? (
            <>
              <FetchMessagesButton />
              <AiSummaryButton />
              <AutoAssignButton />
              <TaskDivisionButton />
              <ConfirmAllButton />
            </>
          ) : (
            <TaskDivisionButton />
          )
        }
      />
      <div className="page-body narrow">
        <SummaryCard />
        <ExtractedTaskList />
      </div>
    </div>
  );
}
