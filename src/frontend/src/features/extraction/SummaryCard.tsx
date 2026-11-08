import { useState } from 'react';
import { Button, Icon, Panel, Tag } from '@/components/ui';
import { cn } from '@/utils/cn';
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

/** The AI summary screen: what the chat decided and what is still open. */
export function SummaryCard({ screen }: { screen: SummaryScreen }) {
  const { project, isAll, activeScript, summary, hasNew, isSummarizing, quotaExceeded } = screen;
  const [isExpanded, setIsExpanded] = useState(false);

  if (!project) {
    return (
      <Panel className="summary-card">
        <div className="summary-empty-state">
          <Icon name="clayDocSummary" size={28} />
          <div>
            <h2 className="summary-heading">Nothing to summarize yet</h2>
            <p className="summary-empty">
              No messages have been synced for this project yet. Once the Discord or Telegram bot
              fetches the chat, the AI summary will appear here.
            </p>
          </div>
        </div>
      </Panel>
    );
  }

  const visiblePoints = isExpanded ? summary.keyPoints : summary.keyPoints.slice(0, 3);
  const hiddenCount = Math.max(0, summary.keyPoints.length - 3);

  return (
    <>
      <Panel className="summary-card" aria-busy={isSummarizing}>
        <div className="summary-meta-strip">
          <div className="summary-meta-chips">
            <span className="summary-meta-chip">
              <Icon name="sparkles" size={12} className="text-primary" />
              <span>AI Summary</span>
            </span>
            <span className="summary-meta-sep" aria-hidden="true">
              ·
            </span>
            <span className="summary-meta-project">
              {isAll ? `${project.name} (All)` : project.name}
            </span>
            <span className="summary-meta-sep" aria-hidden="true">
              ·
            </span>
            <span className="summary-meta-time">{formatSyncTime(summary.latestTime)}</span>
          </div>

          <div className="summary-sync" aria-live="polite">
            {isSummarizing ? (
              <>
                <Icon name="loader" size={12} className="animate-spin text-primary" />
                <span className="summary-sync-state">Summarizing new messages…</span>
              </>
            ) : hasNew ? (
              <>
                <span className="summary-sync-dot is-new" />
                <span className="summary-sync-state">
                  {summary.newMessagesCount} new messages since the last summary
                </span>
              </>
            ) : (
              <>
                <Icon name="checkCircle2" size={12} className="text-green" />
                <span className="summary-sync-state">Up to date</span>
              </>
            )}
          </div>
        </div>

        <h2 className="summary-headline">{summary.synthesisTitle}</h2>

        {quotaExceeded && (
          <div className="summary-quota" role="status">
            <Icon name="alertTriangle" size={16} />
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
              <h3 id="summary-points-title">
                <Icon name="sparkles" size={13} className="text-primary" />
                What the team agreed
              </h3>
              <Tag tone="ghost">
                {summary.keyPoints.length} {summary.keyPoints.length === 1 ? 'point' : 'points'}
              </Tag>
            </div>
            {summary.keyPoints.length === 0 ? (
              <p className="summary-empty">No decisions recorded yet.</p>
            ) : (
              <ul className="summary-points">
                {visiblePoints.map((pt, idx) => (
                  <li key={`${pt.title}-${idx}`} className="summary-point-card">
                    <div className="summary-point-icon">
                      <Icon name="check" size={12} className="text-primary" />
                    </div>
                    <div className="summary-point-content">
                      <strong className="summary-point-title">{pt.title}</strong>
                      <span className="summary-point-detail">{pt.detail}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {hiddenCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="summary-expand-btn"
                icon={isExpanded ? 'chevronUp' : 'chevronDown'}
                onClick={() => setIsExpanded((prev) => !prev)}
              >
                {isExpanded ? 'Show less' : `Show ${hiddenCount} more`}
              </Button>
            )}
          </section>
        </div>

        {summary.unresolvedIssues.length > 0 && (
          <section className="summary-open" aria-labelledby="summary-open-title">
            <div className="summary-section-head">
              <h3 id="summary-open-title">
                <Icon name="alertTriangle" size={13} className="text-amber-ink" />
                Still open
              </h3>
            </div>
            <ul>
              {summary.unresolvedIssues.map((issue, idx) => (
                <li key={`${issue}-${idx}`}>
                  <Icon name="alertTriangle" size={12} className="shrink-0 text-amber-ink mt-0.5" />
                  <span>{issue}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Panel>

      {/* Scenario 5 demo controls, kept out of the way of the summary itself */}
      {import.meta.env.DEV && (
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
      )}
    </>
  );
}
