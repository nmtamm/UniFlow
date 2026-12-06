import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { Button, Icon, Panel, Segmented } from '@/components/ui';
import type { IconName } from '@/components/ui';
import type { SummaryFailure } from '@/types';

import { CheckpointCarousel } from './CheckpointCarousel';
import { MarkdownDocument } from './MarkdownDocument';
import type { SummaryScreen } from './useSummaryScreen';

type SummaryViewMode = 'rendered' | 'raw';

const VIEW_MODE_OPTIONS: Array<{
  value: SummaryViewMode;
  label: string;
}> = [
    { value: 'rendered', label: 'Rendered' },
    { value: 'raw', label: 'Raw' },
  ];

/** Lives in the page's top bar. */
export function SummarizeButton({
  screen,
}: {
  screen: SummaryScreen;
}) {
  const { project, summaryStatus, summarize } = screen;

  if (!project) return null;

  const isSummarizing = summaryStatus === 'processing';

  return (
    <Button
      variant="primary"
      size="sm"
      icon="refresh"
      spinning={isSummarizing}
      disabled={isSummarizing}
      onClick={summarize}
    >
      {isSummarizing ? 'Summarizing…' : 'Summarize'}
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

function Callout({
  icon,
  children,
}: {
  icon: IconName;
  children: ReactNode;
}) {
  return (
    <div className="summary-quota" role="status">
      <Icon name={icon} size={16} />
      <p>{children}</p>
    </div>
  );
}

function FailureCallout({
  failure,
}: {
  failure: SummaryFailure;
}) {
  return (
    <Callout icon={FAILURE_ICON[failure.kind]}>
      <strong>{failure.message}</strong>

      {(failure.kind === 'generator-failed' ||
        failure.kind === 'timeout') && (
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
export function SummaryCard({
  screen,
}: {
  screen: SummaryScreen;
}) {
  const {
    project,
    isAll,
    markdown,
    latestTime,
    hasSummary,
    isLoading,
    summaryStatus,
    failure,
    checkpoints,
    selectedCheckpointId,
    selectCheckpoint,
    searchQuery,
    setSearchQuery,
  } = screen;

  const [viewMode, setViewMode] =
    useState<SummaryViewMode>('rendered');

  const [copied, setCopied] = useState(false);

  const isSummarizing = summaryStatus === 'processing';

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
            <h2 className="summary-heading">
              Nothing to summarize yet
            </h2>

            <p className="summary-empty">
              No messages have been synced for this project yet.
              Once the Discord or Telegram bot fetches the chat,
              the AI summary will appear here.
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

    const blob = new Blob([markdown], {
      type: 'text/markdown;charset=utf-8',
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = slugifyFilename(project.name);

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
  };

  const showDocument =
    !isLoading && hasSummary && Boolean(markdown);

  const statusLabel = isSummarizing
    ? 'Summarizing new messages…'
    : summaryStatus === 'failed'
      ? 'Generation failed'
      : 'Up to date';

  return (
    <Panel className="summary-card" aria-busy={isSummarizing}>
      <div className="summary-meta-strip">
        <div className="summary-meta-chips">
          <span className="summary-meta-chip">
            <Icon
              name="fileText"
              size={12}
              className="text-primary"
            />
            <span>summary.md</span>
          </span>

          <span
            className="summary-meta-sep"
            aria-hidden="true"
          >
            ·
          </span>

          <span className="summary-meta-project">
            {isAll ? `${project.name} (All)` : project.name}
          </span>

          {latestTime && (
            <>
              <span
                className="summary-meta-sep"
                aria-hidden="true"
              >
                ·
              </span>

              <span className="summary-meta-time">
                {latestTime}
              </span>
            </>
          )}
        </div>

        <div className="summary-sync" aria-live="polite">
          {isSummarizing ? (
            <>
              <Icon
                name="loader"
                size={12}
                className="animate-spin text-primary"
              />
              <span className="summary-sync-state">
                {statusLabel}
              </span>
            </>
          ) : summaryStatus === 'failed' ? (
            <>
              <Icon
                name="alertTriangle"
                size={12}
                className="text-warning"
              />
              <span className="summary-sync-state">
                {statusLabel}
              </span>
            </>
          ) : (
            <>
              <Icon
                name="checkCircle2"
                size={12}
                className="text-green"
              />
              <span className="summary-sync-state">
                {statusLabel}
              </span>
            </>
          )}
        </div>
      </div>

      {checkpoints.length > 0 && (
        <CheckpointCarousel
          checkpoints={checkpoints}
          selectedId={selectedCheckpointId}
          onSelectCheckpoint={selectCheckpoint}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          isLoading={isLoading}
        />
      )}

      {showDocument && (
        <div
          className="summary-doc-toolbar"
          role="toolbar"
          aria-label="Markdown document actions"
        >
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

            <Button
              variant="ghost"
              size="xs"
              icon="download"
              onClick={handleDownload}
            >
              Download .md
            </Button>
          </div>
        </div>
      )}

      {failure && <FailureCallout failure={failure} />}

      {isLoading ? (
        <div className="summary-skeleton" role="status">
          <span className="summary-empty">
            Loading the saved summary…
          </span>

          <div className="summary-skeleton-line w-2/5 h-5" aria-hidden="true" />
          <div className="summary-skeleton-line w-full h-3.5" aria-hidden="true" />
          <div className="summary-skeleton-line w-11/12 h-3.5" aria-hidden="true" />
          <div className="summary-skeleton-line w-3/4 h-3.5" aria-hidden="true" />
        </div>
      ) : !showDocument ? (
        <p className="summary-empty">
          No summary has been generated for this project yet.
          Run <strong>Summarize</strong> once the chat has new
          messages.
        </p>
      ) : viewMode === 'raw' ? (
        <pre className="summary-raw" aria-label="Raw markdown">
          <code>{markdown}</code>
        </pre>
      ) : (
        <MarkdownDocument markdown={markdown!} />
      )}
    </Panel>
  );
}