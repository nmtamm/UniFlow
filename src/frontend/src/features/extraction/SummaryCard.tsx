import { Button, Panel, RichText, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useSummaries } from './useExtraction';

/** Conversation summary for each project in view (manager), or the member's own intro. */
export function SummaryCard() {
  const { isManager, member } = useRole();
  const { projectIds, projects, isAll } = useProjectScope();
  const { openModal } = useModals();
  const { data: summaries = {} } = useSummaries();

  if (!isManager) {
    const channels = projects
      .filter((p) => projectIds.includes(p.id))
      .map((p) => p.channel)
      .join(', ');
    return (
      <Panel className="summary-card">
        <span className="summary-card-title">Your assigned action items ({member.name})</span>
        <p>
          Showing tasks extracted from <strong>{channels}</strong> that were assigned to{' '}
          <strong>{member.name}</strong>. Confirm your readiness or request a deadline adjustment
          from your manager.
        </p>
      </Panel>
    );
  }

  const inScope = projects.filter((p) => projectIds.includes(p.id) && summaries[p.id]);
  if (inScope.length === 0) {
    return (
      <Panel className="summary-card">
        <span className="summary-card-title">Conversation summary</span>
        <p>No messages have been synced for this project yet. Use Fetch messages to start.</p>
      </Panel>
    );
  }

  return (
    <>
      {inScope.map((project) => {
        const summary = summaries[project.id];
        return (
          <Panel key={project.id} className="summary-card">
            <div className="row-between">
              <div className="row">
                <span className="summary-card-title">
                  {isAll ? `${project.name} summary` : 'Conversation summary & AI extraction'}
                </span>
                <Tag tone="green">
                  {summary.model} • ~{summary.tokensUsed.toLocaleString('en-US')} tokens
                </Tag>
              </div>
              <div className="row">
                <span className="text-muted text-sm" style={{ fontWeight: 500 }}>
                  Buffer: {summary.bufferedMessages} raw messages (0 tokens)
                </span>
                <Button size="xs" onClick={() => openModal({ id: 'aiSummary' })}>
                  Summarize with AI
                </Button>
              </div>
            </div>
            <p>
              <RichText text={summary.text} />
            </p>
          </Panel>
        );
      })}
    </>
  );
}
