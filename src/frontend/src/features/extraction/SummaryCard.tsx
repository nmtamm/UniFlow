import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/modals';
import { Button, Icon, type IconName, Panel, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import { cn } from '@/utils/cn';
import { formatShort } from '@/utils/date';
import { DeadlineRail } from './DeadlineRail';
import type { DeadlineItem } from './logic';
import { useSummaries } from './useExtraction';

type ScenarioScript = 'up_to_date' | 'new_gemini' | 'fallback_qwen';

interface SmartItem {
  id: string;
  title: string;
  meta: string;
  type: 'task' | 'diagram' | 'doc' | 'integration';
  icon: IconName;
  actionPrompt: string;
  detailBody?: string;
  linkTo?: string;
}

interface KeyPoint {
  title: string;
  detail: string;
}

interface ScenarioState {
  model: string;
  latestTime: string;
  newMessagesCount: number;
  synthesisTitle: string;
  keyPoints: KeyPoint[];
  smartItems: SmartItem[];
  unresolvedIssues: string[];
  /** Tasks with deadlines the AI found in the summarized messages. */
  deadlines: DeadlineItem[];
}

const COMMON_CHIPS: Record<string, SmartItem> = {
  devView1: {
    id: 'DEV-VIEW-1',
    title: '3.2.1 Architecture Diagram',
    meta: "Tam's Approved Revision",
    type: 'diagram',
    icon: 'layers',
    actionPrompt: 'Opening Development View 1 architecture diagram',
    detailBody:
      'System architecture specification formally separating Presentation (React 18 SPA), Domain Core (FastAPI), External Adapters (Discord, Telegram, LLMs), and Relational Storage (SQL Server via Tailscale VPN).',
  },
  taskRework: {
    id: 'TASK-102-R1',
    title: 'TASK-102-R1: User Interviews',
    meta: 'Assigned to Phat · Rework',
    type: 'task',
    icon: 'fileText',
    actionPrompt: 'Navigating to Kanban Board: TASK-102-R1 highlighted',
    detailBody:
      'Manager requested rework on Section 3.2 User Interviews. Phat completed the updated synthesis artifact with 6 interview transcripts.',
    linkTo: '/tasks',
  },
  docPA0: {
    id: 'DOC-PA0',
    title: 'Overleaf PA0 Draft',
    meta: 'LaTeX Report · 18 pages',
    type: 'doc',
    icon: 'fileText',
    actionPrompt: 'Opening Overleaf PA0 document specification',
    detailBody:
      'LaTeX report draft hosted on Overleaf with structured sections, author headers, and academic bibtex references.',
  },
  task101: {
    id: 'TASK-101',
    title: 'TASK-101: Discord Bot Spec',
    meta: 'Crawler cursor pagination',
    type: 'task',
    icon: 'chat',
    actionPrompt: 'Navigating to Kanban Board: TASK-101 highlighted',
    detailBody:
      'Defines Discord bot gateway event listeners, slash command registration, and cursor pagination to stay within the 50 req/sec limit.',
    linkTo: '/tasks',
  },
};

const SCENARIOS: Record<ScenarioScript, ScenarioState> = {
  up_to_date: {
    model: 'Gemini 1.5 Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 0,
    synthesisTitle: 'Sprint 1 architecture realigned and the team is ready to build',
    keyPoints: [
      {
        title: 'Architecture agreed',
        detail:
          "Formally adopted Tam's simplified Development View 1 diagram, decoupling domain services from chat ingestion adapters.",
      },
      {
        title: 'Database and infrastructure',
        detail:
          'Verified SQL Server schema migrations over Tailscale VPN (port 1433) and confirmed Cloudflare R2 object bucket credentials.',
      },
      {
        title: 'Frontend and team rules',
        detail:
          'Validated Zustand Kanban drag-and-drop animations; enforced 2-hour gesture responsiveness tracking SLA.',
      },
    ],
    smartItems: [COMMON_CHIPS.devView1, COMMON_CHIPS.taskRework, COMMON_CHIPS.docPA0],
    unresolvedIssues: [
      'Monitor Discord Gateway crawl rate limits when processing message backlogs (>200 msgs).',
      'Resolve duplicate BibTeX citation warnings in PA0 Overleaf draft before final PDF export.',
    ],
    deadlines: [
      {
        id: 'up-1',
        title: 'Add Development View 1 diagram to SAD section 3.2.1',
        assigneeId: 'u_phat',
        dueDate: '2026-10-17',
        confirmed: true,
        memberReady: false,
      },
      {
        id: 'up-2',
        title: 'Run SQL Server schema migrations on the Tailscale host',
        assigneeId: 'u_hau',
        dueDate: '2026-10-18',
        confirmed: false,
        memberReady: false,
      },
      {
        id: 'up-3',
        title: 'Check Zustand drag-and-drop on tablet widths',
        assigneeId: 'u_anh',
        dueDate: '2026-10-18',
        confirmed: false,
        memberReady: false,
      },
      {
        id: 'up-4',
        title: 'Fix duplicate BibTeX warnings in the PA0 draft',
        assigneeId: 'u_chuong',
        dueDate: '2026-10-20',
        confirmed: true,
        memberReady: false,
      },
      {
        id: 'up-5',
        title: 'Watch Discord crawl rate limits on backlogs over 200 messages',
        assigneeId: 'u_tam',
        dueDate: null,
        confirmed: false,
        memberReady: false,
      },
    ],
  },
  new_gemini: {
    model: 'Gemini 1.5 Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 14,
    synthesisTitle: 'Sprint 1 milestone timing and the crawler rate-limit spec',
    keyPoints: [
      {
        title: 'Messages waiting',
        detail:
          '14 new messages queued in #general discussing prototype review timelines and Discord crawler limits.',
      },
      {
        title: 'Extension requested',
        detail:
          'Tuan Anh requested a 3-hour extension on prototype HTML review due to lab schedule conflict.',
      },
      {
        title: 'Next step',
        detail: 'Summarize the 14 new messages to fold them into this summary and the task list.',
      },
    ],
    smartItems: [
      COMMON_CHIPS.devView1,
      {
        id: 'TASK-104',
        title: 'TASK-104: Prototype Review',
        meta: 'Tuan Anh · Extension requested',
        type: 'task',
        icon: 'clock',
        actionPrompt: 'Navigating to Kanban Board: TASK-104 highlighted',
        detailBody:
          'Interactive prototype HTML draft review assigned to Tuan Anh. Pending 3-hour extension approval.',
        linkTo: '/tasks',
      },
      COMMON_CHIPS.task101,
    ],
    unresolvedIssues: [
      '14 unread messages arrived since checkpoint awaiting incremental synthesis.',
      'Tuan Anh requested a 3-hour extension on prototype HTML review.',
    ],
    deadlines: [
      {
        id: 'ng-1',
        title: 'Review interactive prototype HTML draft',
        assigneeId: 'u_anh',
        dueDate: '2026-10-17',
        confirmed: false,
        memberReady: false,
      },
      {
        id: 'ng-2',
        title: 'Write the Discord crawler cursor pagination spec',
        assigneeId: 'u_tam',
        dueDate: '2026-10-19',
        confirmed: true,
        memberReady: false,
      },
    ],
  },
  fallback_qwen: {
    model: 'Gemini 1.5 Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 22,
    synthesisTitle: 'Message spike while Gemini is over its quota',
    keyPoints: [
      {
        title: 'Traffic spike',
        detail:
          '22 unread messages queued in #general; cloud Gemini API quota exceeded (HTTP 429 Resource Exhausted).',
      },
      {
        title: 'Fallback ready',
        detail: 'Secondary Qwen2.5-7B local engine (Colab + ngrok) primed for zero-drop ingestion.',
      },
      {
        title: 'Next step',
        detail: 'Summarize now and UniFlow will switch to the local Qwen model automatically.',
      },
    ],
    smartItems: [
      {
        id: 'AI-FALLBACK',
        title: 'Qwen2.5-7B Local Endpoint',
        meta: 'Google Colab + ngrok bridge',
        type: 'integration',
        icon: 'sparkles',
        actionPrompt: 'Inspecting Qwen2.5-7B local fallback telemetry',
        detailBody:
          'Secondary LLM endpoint hosted on Google Colab with an active ngrok SSL tunnel. Automatically engages upon Gemini HTTP 429 or network timeouts.',
      },
      COMMON_CHIPS.devView1,
      COMMON_CHIPS.taskRework,
    ],
    unresolvedIssues: [
      'High traffic load: Google Gemini API quota threshold reached (HTTP 429).',
      '22 delta messages pending synthesis via secondary local LLM adapter.',
    ],
    deadlines: [
      {
        id: 'fq-1',
        title: 'Switch summaries to local Qwen while Gemini is over quota',
        assigneeId: 'u_tam',
        dueDate: '2026-10-17',
        confirmed: false,
        memberReady: false,
      },
      {
        id: 'fq-2',
        title: 'Check GPU memory headroom for Qwen2.5-7B',
        assigneeId: 'u_anh',
        dueDate: null,
        confirmed: false,
        memberReady: false,
      },
    ],
  },
};

/** What each demo scenario looks like right after the user summarizes the new messages. */
const AFTER_SUMMARY: Record<Exclude<ScenarioScript, 'up_to_date'>, ScenarioState> = {
  // Scenario 5 Flow B: Gemini Flash incremental success
  new_gemini: {
    model: 'Gemini 1.5 Flash',
    latestTime: 'Just now',
    newMessagesCount: 0,
    synthesisTitle: 'Sprint 1 scope locked and crawler pagination approved',
    keyPoints: [
      {
        title: 'Extension granted',
        detail:
          'Granted 3-hour extension to Tuan Anh for prototype review without impacting Friday cutoff.',
      },
      {
        title: 'Crawler pagination',
        detail:
          'Implemented cursor pagination with backoff, eliminating Discord 429 gateway rate-limit spikes.',
      },
      {
        title: 'Rework closed',
        detail: "Closed TASK-102-R1 rework loop with Phat's updated interview synthesis artifact.",
      },
    ],
    smartItems: [COMMON_CHIPS.devView1, COMMON_CHIPS.taskRework, COMMON_CHIPS.docPA0],
    unresolvedIssues: [
      'Monitor Discord bot webhook connection stability across network reconnects.',
    ],
    deadlines: [
      {
        id: 'ng-a1',
        title: 'Finish prototype review (3-hour extension granted)',
        assigneeId: 'u_anh',
        dueDate: '2026-10-17',
        confirmed: true,
        memberReady: false,
      },
      {
        id: 'ng-a2',
        title: 'Close TASK-102-R1 interview rework',
        assigneeId: 'u_phat',
        dueDate: '2026-10-17',
        confirmed: true,
        memberReady: true,
      },
      {
        id: 'ng-a3',
        title: 'Ship crawler cursor pagination with backoff',
        assigneeId: 'u_tam',
        dueDate: '2026-10-18',
        confirmed: true,
        memberReady: false,
      },
      {
        id: 'ng-a4',
        title: 'Test the Discord bot webhook across network reconnects',
        assigneeId: 'u_hau',
        dueDate: '2026-10-21',
        confirmed: false,
        memberReady: false,
      },
      {
        id: 'ng-a5',
        title: 'Lock Sprint 1 scope on the task board',
        assigneeId: 'u_chuong',
        dueDate: null,
        confirmed: false,
        memberReady: false,
      },
    ],
  },
  // Scenario 5 Alt: primary LLM rate limit, fallback to local Qwen 7B
  fallback_qwen: {
    model: 'Qwen2.5-7B (fallback)',
    latestTime: 'Just now',
    newMessagesCount: 0,
    synthesisTitle: 'Local Qwen took over and PA1 architecture is ready',
    keyPoints: [
      {
        title: 'No messages dropped',
        detail:
          'Secondary Qwen2.5-7B synthesized 22 delta messages without dropped events after Gemini 429 quota alert.',
      },
      {
        title: 'Overleaf report fixed',
        detail:
          'Resolved LaTeX compilation warnings and updated bibtex author references for PA1 submission.',
      },
      {
        title: 'Container networking',
        detail:
          'Confirmed Docker Compose port bindings for FastAPI (8000) and SQL Server (1433) over Tailscale.',
      },
    ],
    smartItems: [
      {
        id: 'AI-FALLBACK',
        title: 'Qwen2.5-7B Local Endpoint',
        meta: 'Synthesized 22 messages with zero errors',
        type: 'integration',
        icon: 'sparkles',
        actionPrompt: 'Inspecting Qwen2.5-7B failover log',
        detailBody:
          'Successfully completed inference on 22 delta messages. Memory usage: 14.8 GB VRAM. Zero dropped events.',
      },
      COMMON_CHIPS.devView1,
      COMMON_CHIPS.taskRework,
    ],
    unresolvedIssues: [
      'Renew Colab ngrok tunnel token before scheduled nightly automated sync.',
      'Monitor host workstation GPU temperature during continuous local batch inference.',
    ],
    deadlines: [
      {
        id: 'fq-a1',
        title: 'Renew the Colab ngrok tunnel token before the nightly sync',
        assigneeId: 'u_tam',
        dueDate: '2026-10-17',
        confirmed: false,
        memberReady: false,
      },
      {
        id: 'fq-a2',
        title: 'Fix PA1 Overleaf compile warnings and BibTeX authors',
        assigneeId: 'u_chuong',
        dueDate: '2026-10-18',
        confirmed: true,
        memberReady: false,
      },
      {
        id: 'fq-a3',
        title: 'Verify Docker Compose ports for FastAPI and SQL Server',
        assigneeId: 'u_hau',
        dueDate: '2026-10-20',
        confirmed: false,
        memberReady: false,
      },
      {
        id: 'fq-a4',
        title: 'Watch GPU temperature during local batch inference',
        assigneeId: 'u_anh',
        dueDate: null,
        confirmed: false,
        memberReady: false,
      },
    ],
  },
};

const DEMO_SCRIPTS: Array<{ value: ScenarioScript; label: string; hint: string }> = [
  {
    value: 'up_to_date',
    label: 'Up to date',
    hint: 'Scenario 5, flow A: no new messages since the last summary',
  },
  {
    value: 'new_gemini',
    label: '14 new messages',
    hint: 'Scenario 5, flow B: new messages summarized by Gemini Flash',
  },
  {
    value: 'fallback_qwen',
    label: 'Gemini over quota',
    hint: 'Scenario 5, alternative flow: Gemini hits its rate limit and local Qwen 7B takes over',
  },
];

/** "2026-10-21 14:30" becomes "Oct 21 at 14:30"; anything else ("Just now") is shown as is. */
function formatSyncTime(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(value);
  return match ? `${formatShort(match[1])} at ${match[2]}` : value;
}

/** The AI summary screen: what the chat decided, what is still open, and the deadlines it set. */
export function SummaryCard() {
  const navigate = useNavigate();
  const { projectIds, projects, isAll } = useProjectScope();
  const { data: summaries = {} } = useSummaries();
  const showToast = useToast();

  const [activeScript, setActiveScript] = useState<ScenarioScript>('up_to_date');
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [scenarioState, setScenarioState] = useState<ScenarioState>(SCENARIOS.up_to_date);

  // Modals
  const [showDiagramModal, setShowDiagramModal] = useState(false);
  const [activeSmartItem, setActiveSmartItem] = useState<SmartItem | null>(null);

  const inScope = projects.filter((p) => projectIds.includes(p.id) && summaries[p.id]);
  if (inScope.length === 0) {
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

  const source = summaries[inScope[0].id];
  const hasNew = scenarioState.newMessagesCount > 0;

  const selectScript = (script: ScenarioScript) => {
    setActiveScript(script);
    setScenarioState(SCENARIOS[script]);
  };

  const handleSummarize = () => {
    if (!hasNew) {
      showToast(
        'Conversation is up to date (no new messages found since latest checkpoint).',
        'info',
      );
      return;
    }

    setIsSummarizing(true);
    setTimeout(() => {
      setIsSummarizing(false);
      if (activeScript === 'fallback_qwen') {
        setScenarioState(AFTER_SUMMARY.fallback_qwen);
        showToast(
          'Gemini rate limit exceeded. Automatically synthesized via local Qwen2.5-7B fallback.',
          'success',
        );
      } else {
        setScenarioState(AFTER_SUMMARY.new_gemini);
        showToast(
          'Incremental summary generated with Gemini 1.5 Flash (14 new messages merged).',
          'success',
        );
      }
    }, 600);
  };

  const handleSmartItemClick = (item: SmartItem) => {
    if (item.type === 'diagram') {
      setShowDiagramModal(true);
      return;
    }
    setActiveSmartItem(item);
  };

  return (
    <>
      <Panel className="summary-card" aria-busy={isSummarizing}>
        <header className="summary-head">
          <div className="summary-head-text">
            <p className="summary-sync" aria-live="polite">
              {isAll && <Tag tone="ghost">{inScope[0].name}</Tag>}
              <span className={cn('summary-sync-dot', hasNew ? 'is-new' : 'is-current')} />
              <span className="summary-sync-state">
                {isSummarizing
                  ? 'Summarizing new messages…'
                  : hasNew
                    ? `${scenarioState.newMessagesCount} new messages since the last summary`
                    : 'Up to date'}
              </span>
              <span className="summary-sync-detail">
                Summarized {formatSyncTime(scenarioState.latestTime)} from {source.channel} with{' '}
                {scenarioState.model}
              </span>
            </p>
          </div>
          <Button
            variant={hasNew ? 'primary' : 'ghost'}
            size="md"
            icon={hasNew ? 'sparkles' : 'refresh'}
            spinning={isSummarizing}
            disabled={isSummarizing}
            onClick={handleSummarize}
          >
            {hasNew
              ? `Summarize ${scenarioState.newMessagesCount} new messages`
              : 'Check for new messages'}
          </Button>
        </header>

        <h2 className="summary-headline">{scenarioState.synthesisTitle}</h2>

        <div className="summary-columns">
          <div className="summary-main">
            <section aria-labelledby="summary-points-title">
              <div className="summary-section-head">
                <h3 id="summary-points-title">What the team agreed</h3>
              </div>
              <ul className="summary-points">
                {scenarioState.keyPoints.map((pt) => (
                  <li key={pt.title}>
                    <strong>{pt.title}</strong>
                    <span>{pt.detail}</span>
                  </li>
                ))}
              </ul>
            </section>

            {scenarioState.unresolvedIssues.length > 0 && (
              <section className="summary-open" aria-labelledby="summary-open-title">
                <div className="summary-section-head">
                  <h3 id="summary-open-title">
                    <Icon name="alert" size={14} />
                    Still open
                  </h3>
                </div>
                <ul>
                  {scenarioState.unresolvedIssues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </section>
            )}

            {scenarioState.smartItems.length > 0 && (
              <section aria-labelledby="summary-links-title">
                <div className="summary-section-head">
                  <h3 id="summary-links-title">Mentioned in the chat</h3>
                </div>
                <div className="summary-links">
                  {scenarioState.smartItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="summary-link"
                      onClick={() => handleSmartItemClick(item)}
                    >
                      <Icon name={item.icon} size={14} />
                      <span className="summary-link-text">
                        <span className="summary-link-title">{item.title}</span>
                        <span className="summary-link-meta">{item.meta}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>

          <DeadlineRail items={scenarioState.deadlines} />
        </div>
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
            onClick={() => selectScript(script.value)}
          >
            {script.label}
          </button>
        ))}
      </div>

      {showDiagramModal && (
        <Modal
          open={showDiagramModal}
          onClose={() => setShowDiagramModal(false)}
          title="UniFlow System Architecture: Development View 1"
          subtitle="Section 3.2.1 — Tam's Approved Revision for PA0 / PA1 Documentation"
          icon="layers"
          maxWidth={880}
          footer={
            <div
              className="row"
              style={{ width: '100%', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span className="text-muted text-xs">
                Rendered from <code>/diagrams/development-view-1.svg</code>
              </span>
              <Button size="sm" variant="ghost" onClick={() => setShowDiagramModal(false)}>
                Close Viewer
              </Button>
            </div>
          }
        >
          <div style={{ padding: '8px 0', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                borderRadius: 12,
                overflow: 'hidden',
                border: '1px solid var(--border)',
                background: '#ffffff',
              }}
            >
              <img
                src="/diagrams/development-view-1.svg"
                alt="UniFlow System Architecture Development View 1"
                style={{ width: '100%', height: 'auto', display: 'block' }}
              />
            </div>
            <p className="text-muted text-xs" style={{ margin: 0, lineHeight: 1.5 }}>
              Separates Presentation (React 18 SPA + Zustand), Application Core (FastAPI TaskService
              &amp; AIExtractionService), External Adapters (Discord, Telegram, Gemini, Qwen), and
              Storage (SQL Server via Tailscale VPN, Cloudflare R2).
            </p>
          </div>
        </Modal>
      )}

      {activeSmartItem && (
        <Modal
          open={Boolean(activeSmartItem)}
          onClose={() => setActiveSmartItem(null)}
          title={activeSmartItem.title}
          subtitle={activeSmartItem.meta}
          icon={activeSmartItem.icon}
          maxWidth={540}
          footer={
            <div className="row" style={{ width: '100%', justifyContent: 'flex-end', gap: 8 }}>
              <Button size="sm" variant="ghost" onClick={() => setActiveSmartItem(null)}>
                Close
              </Button>
              {activeSmartItem.linkTo && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const to = activeSmartItem.linkTo!;
                    setActiveSmartItem(null);
                    navigate(to);
                  }}
                >
                  Open task board
                </Button>
              )}
            </div>
          }
        >
          <p style={{ fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.55, margin: 0 }}>
            {activeSmartItem.detailBody}
          </p>
        </Modal>
      )}
    </>
  );
}
