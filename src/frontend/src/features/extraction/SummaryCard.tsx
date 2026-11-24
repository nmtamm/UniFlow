import { Fragment, useState } from 'react';
import { Button, Icon, Panel, Tag } from '@/components/ui';
import type { IconName } from '@/components/ui';
import type { SummaryFailure } from '@/types';
import { cn } from '@/utils/cn';
import { formatRetryDelay } from './logic';
import { parseInline, type SummarySection } from './summaryMarkdown';
import { DEMO_SCRIPTS } from './summaryScenarios';
import type { SummaryScreen } from './useSummaryScreen';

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

/** Renders `**bold**` runs without ever handing model output to dangerouslySetInnerHTML. */
function InlineText({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((token, index) =>
        token.bold ? (
          <strong key={index}>{token.text}</strong>
        ) : (
          <Fragment key={index}>{token.text}</Fragment>
        ),
      )}
    </>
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

function FailureCallout({ failure, retrySeconds }: { failure: SummaryFailure; retrySeconds: number }) {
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

/** Decisions and key points, as progressively disclosed cards. */
function AgreedSection({ section }: { section: SummarySection }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const visible = isExpanded ? section.items : section.items.slice(0, 3);
  const hiddenCount = Math.max(0, section.items.length - 3);

  return (
    <section aria-labelledby="summary-points-title">
      <div className="summary-section-head">
        <h3 id="summary-points-title">
          <Icon name="sparkles" size={13} className="text-primary" />
          {section.heading || 'What the team agreed'}
        </h3>
        <Tag tone="ghost">
          {section.items.length} {section.items.length === 1 ? 'point' : 'points'}
        </Tag>
      </div>
      {section.paragraphs.map((text, index) => (
        <p key={index} className="summary-paragraph">
          <InlineText text={text} />
        </p>
      ))}
      {section.items.length === 0 ? (
        <p className="summary-empty">No decisions recorded yet.</p>
      ) : (
        <ul className="summary-points">
          {visible.map((item, index) => (
            <li key={`${item.title ?? item.detail}-${index}`} className="summary-point-card">
              <div className="summary-point-icon">
                <Icon name="check" size={12} className="text-primary" />
              </div>
              <div className="summary-point-content">
                {item.title && <strong className="summary-point-title">{item.title}</strong>}
                <span className="summary-point-detail">
                  <InlineText text={item.detail} />
                </span>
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
  );
}

/** Anything the model wrote under its own heading that is neither a decision nor an open item. */
function GenericSection({ section }: { section: SummarySection }) {
  return (
    <section>
      {section.heading && (
        <div className="summary-section-head">
          <h3>
            <Icon name="fileText" size={13} className="text-primary" />
            {section.heading}
          </h3>
        </div>
      )}
      {section.paragraphs.map((text, index) => (
        <p key={index} className="summary-paragraph">
          <InlineText text={text} />
        </p>
      ))}
      {section.items.length > 0 && (
        <ul className="summary-points">
          {section.items.map((item, index) => (
            <li key={index} className="summary-point-card">
              <div className="summary-point-icon">
                <Icon name="check" size={12} className="text-primary" />
              </div>
              <div className="summary-point-content">
                {item.title && <strong className="summary-point-title">{item.title}</strong>}
                <span className="summary-point-detail">
                  <InlineText text={item.detail} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The AI summary screen: what the chat decided and what is still open. */
export function SummaryCard({ screen }: { screen: SummaryScreen }) {
  const {
    project,
    isAll,
    isLive,
    activeScript,
    sections,
    headline,
    latestTime,
    newMessagesCount,
    hasNew,
    hasSummary,
    isLoading,
    isSummarizing,
    reason,
    failure,
    retrySeconds,
  } = screen;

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

  const openSections = sections.filter(({ kind }) => kind === 'open');
  const bodySections = sections.filter(({ kind }) => kind !== 'open');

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

        {headline && <h2 className="summary-headline">{headline}</h2>}

        {failure && <FailureCallout failure={failure} retrySeconds={retrySeconds} />}

        {!failure && reason === 'insufficient_messages' && (
          <Callout icon="clock">
            <strong>Not enough new messages yet.</strong> The server counted {newMessagesCount} since
            the last checkpoint and kept the previous summary. They stay eligible for the next run.
          </Callout>
        )}

        {isLoading ? (
          <p className="summary-empty" role="status">
            Loading the saved summary…
          </p>
        ) : !hasSummary ? (
          <p className="summary-empty">
            No summary has been generated for this project yet. Run <strong>Summarize</strong> once
            the chat has new messages.
          </p>
        ) : (
          <div className="summary-board">
            {bodySections.map((section, index) =>
              section.kind === 'agreed' ? (
                <AgreedSection key={index} section={section} />
              ) : (
                <GenericSection key={index} section={section} />
              ),
            )}
          </div>
        )}

        {openSections.map((section, index) => (
          <section key={index} className="summary-open" aria-labelledby={`summary-open-${index}`}>
            <div className="summary-section-head">
              <h3 id={`summary-open-${index}`}>
                <Icon name="alertTriangle" size={13} className="text-amber-ink" />
                {section.heading || 'Still open'}
              </h3>
            </div>
            <ul>
              {section.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Icon
                    name="alertTriangle"
                    size={12}
                    className="shrink-0 text-amber-ink mt-0.5"
                  />
                  <span>
                    {item.title && <strong>{item.title} </strong>}
                    <InlineText text={item.detail} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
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
