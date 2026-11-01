import { Button, Icon, Panel, Tag } from '@/components/ui';
import { cn } from '@/utils/cn';
import { DeadlineRail } from './DeadlineRail';
import { DEMO_SCRIPTS, formatSyncTime } from './summaryScenarios';
import type { SummaryScreen } from './useSummaryScreen';

/** Lives in the page's top bar; summarizes the messages that arrived since the last summary. */
export function SummarizeButton({ screen }: { screen: SummaryScreen }) {
  const { project, hasNew, isSummarizing, summary, summarize } = screen;
  if (!project) return null;
  return (
    <Button
      variant={hasNew ? 'primary' : 'ghost'}
      size="sm"
      icon={hasNew ? 'sparkles' : 'refresh'}
      spinning={isSummarizing}
      disabled={isSummarizing}
      onClick={summarize}
    >
      {hasNew ? `Summarize ${summary.newMessagesCount} new messages` : 'Check for new messages'}
    </Button>
  );
}

/** The AI summary screen: what the chat decided, the deadlines it set, and what is still open. */
export function SummaryCard({ screen }: { screen: SummaryScreen }) {
  const { project, isAll, activeScript, summary, hasNew, isSummarizing, quotaExceeded } = screen;

  if (!project) {
    return (
      <Panel className="summary-card">
        <div className="summary-empty-state">
          <Icon name="clayDocSummary" size={28} />
          <div>
            <h2 className="summary-heading">Nothing to summarize yet</h2>
            <p className="summary-empty">
              No messages have been synced for this project yet. Once the Discord or Telegram bot
              fetches the chat, the summary and its deadlines show up here.
            </p>
          </div>
        </div>
      </Panel>
    );
  }

  return (
    <>
      <Panel className="summary-card" aria-busy={isSummarizing}>
        <h2 className="summary-headline">{summary.synthesisTitle}</h2>
        <p className="summary-sync" aria-live="polite">
          {isAll && <Tag tone="ghost">{project.name}</Tag>}
          <span className={cn('summary-sync-dot', hasNew ? 'is-new' : 'is-current')} />
          <span className="summary-sync-state">
            {isSummarizing
              ? 'Summarizing new messages…'
              : hasNew
                ? `${summary.newMessagesCount} new messages since the last summary`
                : 'Up to date'}
          </span>
        </p>

        {quotaExceeded && (
          <div className="summary-quota" role="status">
            <Icon name="alert" size={16} />
            <p>
              <strong>Gemini is over its quota.</strong> The {summary.newMessagesCount} new messages
              were not summarized, so this is still the summary from{' '}
              {formatSyncTime(summary.latestTime)}. Try again after the quota resets.
            </p>
          </div>
        )}

        <div className="summary-board">
          <section aria-labelledby="summary-points-title">
            <div className="summary-section-head">
              <h3 id="summary-points-title">What the team agreed</h3>
              <span className="summary-section-count">
                {summary.keyPoints.length} {summary.keyPoints.length === 1 ? 'point' : 'points'}
              </span>
            </div>
            <ul className="summary-points">
              {summary.keyPoints.map((pt) => (
                <li key={pt.title}>
                  <strong>{pt.title}</strong>
                  <span>{pt.detail}</span>
                </li>
              ))}
            </ul>
          </section>

          <DeadlineRail items={summary.deadlines} />
        </div>

        {summary.unresolvedIssues.length > 0 && (
          <section className="summary-open" aria-labelledby="summary-open-title">
            <div className="summary-section-head">
              <h3 id="summary-open-title">
                <Icon name="alert" size={14} />
                Still open
              </h3>
            </div>
            <ul>
              {summary.unresolvedIssues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </section>
        )}
      </Panel>

      {/* Scenario 5 demo controls, kept out of the way of the summary itself */}
      <div className="summary-demo" role="group" aria-label="Demo scenario">
        <span className="summary-demo-label">Demo scenario</span>
        {DEMO_SCRIPTS.map((script) => (
          <button
            key={script.value}
            type="button"
            className={cn('summary-demo-btn', activeScript === script.value && 'active')}
            aria-pressed={activeScript === script.value}
            title={script.hint}
            onClick={() => screen.selectScript(script.value)}
          >
            {script.label}
          </button>
        ))}
      </div>
    </>
  );
}
