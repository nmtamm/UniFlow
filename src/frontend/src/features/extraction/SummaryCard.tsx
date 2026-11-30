import { useEffect, useState } from 'react';
import { Button, Icon, Panel, Segmented } from '@/components/ui';
import type { IconName } from '@/components/ui';
import type { SummaryFailure } from '@/types';
import { cn } from '@/utils/cn';
import { CheckpointCarousel } from './CheckpointCarousel';
import { formatRetryDelay } from './logic';
import { MarkdownDocument } from './MarkdownDocument';
import { DEMO_SCRIPTS } from './summaryScenarios';
import type { SummaryScreen } from './useSummaryScreen';

type SummaryViewMode = 'rendered' | 'raw';

const VIEW_MODE_OPTIONS: Array<{ value: SummaryViewMode; label: string }> = [
  { value: 'rendered', label: 'Rendered' },
  { value: 'raw', label: 'Raw' },
];

/** Lives in the page's top bar; summarizes the messages that arrived since the last summary. */
export function SummarizeButton({ screen }: { screen: SummaryScreen }) {
  const { project, hasNew, isSummarizing, newMessagesCount, retrySeconds, summarize } = screen;
  if (!project) return null;
  const waiting = retrySeconds > 0;
  return (
    <Button
      variant={hasNew && !waiting ? 'primary' : 'ghost'}
      size="sm"
      icon={waiting ? 'clock' : hasNew ? 'sparkles' : 'refresh'}
      spinning={isSummarizing}
      disabled={isSummarizing || waiting}
      onClick={summarize}
    >
      {waiting
        ? `Retry in ${formatRetryDelay(retrySeconds)}`
        : hasNew
          ? `Summarize ${newMessagesCount} new messages`
          : 'Check for new messages'}
    </Button>
  );
}

const FAILURE_ICON: Record<SummaryFailure['kind'], IconName> = {
  'missing-project': 'alertTriangle',
  locked: 'clock',
  'window-too-large': 'alertTriangle',
  'invalid-request': 'alertTriangle',
  throttled: 'clock',
  'generator-failed': 'shieldAlert',
  'not-connected': 'server',
  timeout: 'clock',
  unknown: 'alertTriangle',
};

/** One amber callout, reused for every non-fatal state so the card keeps a single warning style. */
function Callout({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <div className="summary-quota" role="status">
      <Icon name={icon} size={16} />
      <p>{children}</p>
    </div>
  );
}

function FailureCallout({
  failure,
  retrySeconds,
}: {
  failure: SummaryFailure;
  retrySeconds: number;
}) {
  return (
    <Callout icon={FAILURE_ICON[failure.kind]}>
      <strong>{failure.message}</strong>
      {failure.kind === 'throttled' && retrySeconds > 0 && (
        <> You can try again in {formatRetryDelay(retrySeconds)}.</>
      )}
      {(failure.kind === 'generator-failed' || failure.kind === 'timeout') && (
        <> The summary below is the last one that saved successfully.</>
      )}
      {failure.kind === 'not-connected' && (
        <> Reading the stored summary still works; generating a new one needs the AI integration.</>
      )}
    </Callout>
  );
}

function slugifyFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'project'}-summary.md`;
}

/** The AI summary screen: renders the backend's Markdown summary as a clean document. */
export function SummaryCard({ screen }: { screen: SummaryScreen }) {
  const {
    project,
    isAll,
    isLive,
    activeScript,
    markdown,
    latestTime,
    newMessagesCount,
    hasNew,
    hasSummary,
    isLoading,
    isSummarizing,
    reason,
    failure,
    retrySeconds,
    checkpoints = [],
    selectedCheckpointId = null,
    selectCheckpoint = () => {},
    searchQuery = '',
    setSearchQuery = () => {},
    isCheckpointsLoading = false,
  } = screen;

  const [viewMode, setViewMode] = useState<SummaryViewMode>('rendered');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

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

  const handleCopy = async () => {
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    if (!markdown) return;
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = slugifyFilename(project.name);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const showDocument = !isLoading && hasSummary && Boolean(markdown);

  return (
    <>
      <Panel className="summary-card" aria-busy={isSummarizing}>
        <div className="summary-meta-strip">
          <div className="summary-meta-chips">
            <span className="summary-meta-chip">
              <Icon name="fileText" size={12} className="text-primary" />
              <span>summary.md</span>
            </span>
            <span className="summary-meta-sep" aria-hidden="true">
              ·
            </span>
            <span className="summary-meta-project">
              {isAll ? `${project.name} (All)` : project.name}
            </span>
            {latestTime && (
              <>
                <span className="summary-meta-sep" aria-hidden="true">
                  ·
                </span>
                <span className="summary-meta-time">{latestTime}</span>
              </>
            )}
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
                  {newMessagesCount} new messages since the last summary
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

        {/* Checkpoint Carousel: visual timeline of past summaries */}
        {(checkpoints.length > 0 || isCheckpointsLoading) && (
          <CheckpointCarousel
            checkpoints={checkpoints}
            selectedId={selectedCheckpointId}
            onSelectCheckpoint={selectCheckpoint}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            isLoading={isCheckpointsLoading}
          />
        )}

        {showDocument && (
          <div className="summary-doc-toolbar" role="toolbar" aria-label="Markdown document actions">
            <Segmented
              options={VIEW_MODE_OPTIONS}
              value={viewMode}
              onChange={setViewMode}
              label="Summary view mode"
            />
            <div className="summary-doc-actions">
              <Button
                variant="ghost"
                size="xs"
                icon={copied ? 'check' : 'copy'}
                onClick={() => void handleCopy()}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button variant="ghost" size="xs" icon="download" onClick={handleDownload}>
                Download .md
              </Button>
            </div>
          </div>
        )}

        {failure && <FailureCallout failure={failure} retrySeconds={retrySeconds} />}

        {!failure && reason === 'insufficient_messages' && (
          <Callout icon="clock">
            <strong>Not enough new messages yet.</strong> The server counted {newMessagesCount}{' '}
            since the last checkpoint and kept the previous summary. They stay eligible for the next
            run.
          </Callout>
        )}

        {isLoading ? (
          <div className="summary-skeleton" role="status">
            <span className="summary-empty">Loading the saved summary…</span>
            <div className="summary-skeleton-line w-2/5 h-5" aria-hidden="true" />
            <div className="summary-skeleton-line w-full h-3.5" aria-hidden="true" />
            <div className="summary-skeleton-line w-11/12 h-3.5" aria-hidden="true" />
            <div className="summary-skeleton-line w-3/4 h-3.5" aria-hidden="true" />
          </div>
        ) : !showDocument ? (
          <p className="summary-empty">
            No summary has been generated for this project yet. Run <strong>Summarize</strong> once
            the chat has new messages.
          </p>
        ) : viewMode === 'raw' ? (
          <pre className="summary-raw" aria-label="Raw markdown">
            <code>{markdown}</code>
          </pre>
        ) : (
          <MarkdownDocument markdown={markdown!} />
        )}
      </Panel>

      {/* Scenario 5 demo controls, kept out of the way of the summary itself */}
      {import.meta.env.DEV && !isLive && (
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
