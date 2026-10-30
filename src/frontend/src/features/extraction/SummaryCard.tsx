import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/modals';
import { Button, Icon, type IconName, Panel, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { cn } from '@/utils/cn';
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
    model: 'Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 0,
    synthesisTitle: 'Sprint 1 Architecture Realignment & Technical Readiness',
    keyPoints: [
      {
        title: 'Architecture Consensus',
        detail:
          "Formally adopted Tam's simplified Development View 1 diagram, decoupling domain services from chat ingestion adapters.",
      },
      {
        title: 'Database & Infrastructure',
        detail:
          'Verified SQL Server schema migrations over Tailscale VPN (port 1433) and confirmed Cloudflare R2 object bucket credentials.',
      },
      {
        title: 'Frontend & Governance',
        detail:
          'Validated Zustand Kanban drag-and-drop animations; enforced 2-hour gesture responsiveness tracking SLA.',
      },
    ],
    smartItems: [COMMON_CHIPS.devView1, COMMON_CHIPS.taskRework, COMMON_CHIPS.docPA0],
    unresolvedIssues: [
      'Monitor Discord Gateway crawl rate limits when processing message backlogs (>200 msgs).',
      'Resolve duplicate BibTeX citation warnings in PA0 Overleaf draft before final PDF export.',
    ],
  },
  new_gemini: {
    model: 'Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 14,
    synthesisTitle: 'Sprint 1 Milestone Calibration & Crawler Rate-Limit Spec',
    keyPoints: [
      {
        title: 'Pending Ingestion',
        detail:
          '14 new messages queued in #general discussing prototype review timelines and Discord crawler limits.',
      },
      {
        title: 'Extension Request',
        detail:
          'Tuan Anh requested a 3-hour extension on prototype HTML review due to lab schedule conflict.',
      },
      {
        title: 'Action Required',
        detail:
          'Click the AI Conversation Summary button above to merge delta messages into the sprint board.',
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
  },
  fallback_qwen: {
    model: 'Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 22,
    synthesisTitle: 'High-Volume Message Spike & Gemini Quota Alert',
    keyPoints: [
      {
        title: 'Traffic Spike',
        detail:
          '22 unread messages queued in #general; cloud Gemini API quota exceeded (HTTP 429 Resource Exhausted).',
      },
      {
        title: 'Failover Ready',
        detail:
          'Secondary Qwen2.5-7B local engine (Colab + ngrok) primed for zero-drop ingestion.',
      },
      {
        title: 'Action Required',
        detail:
          'Click the title button above to execute automatic failover synthesis via local secondary LLM.',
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
  },
};

/**
 * Minimalist, high-signal Intelligent Chat Summarization card.
 */
export function SummaryCard() {
  const navigate = useNavigate();
  const { isManager } = useRole();
  const { projectIds, projects, isAll } = useProjectScope();
  const { data: summaries = {} } = useSummaries();
  const showToast = useToast();

  const [activeScript, setActiveScript] = useState<ScenarioScript>('up_to_date');
  const [showDetails, setShowDetails] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [scenarioState, setScenarioState] = useState<ScenarioState>(SCENARIOS.up_to_date);

  // Modals
  const [showDiagramModal, setShowDiagramModal] = useState(false);
  const [activeSmartItem, setActiveSmartItem] = useState<SmartItem | null>(null);

  // Members see their assigned extracted tasks directly without redundant boilerplate cards.
  if (!isManager) {
    return null;
  }

  const inScope = projects.filter((p) => projectIds.includes(p.id) && summaries[p.id]);
  if (inScope.length === 0) {
    return (
      <Panel className="summary-card">
        <div className="summary-card-header">
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <Icon name="clayDocSummary" size={20} />
            <span className="summary-title-text">AI Conversation Summary</span>
          </div>
          <Tag tone="ink" style={{ fontSize: 10, padding: '1px 7px' }}>
            Awaiting sync
          </Tag>
        </div>
        <p className="summary-card-text text-muted" style={{ margin: '8px 0 0 0' }}>
          No messages have been synced for this project scope yet.
        </p>
      </Panel>
    );
  }

  const selectScript = (script: ScenarioScript) => {
    setActiveScript(script);
    setScenarioState(SCENARIOS[script]);
    setShowDetails(false);
  };

  const handleSummarize = () => {
    if (scenarioState.newMessagesCount === 0) {
      showToast('Conversation is up to date (no new messages found since latest checkpoint).', 'info');
      return;
    }

    setIsSummarizing(true);
    setTimeout(() => {
      setIsSummarizing(false);
      if (activeScript === 'fallback_qwen') {
        // Scenario 5 Alt: Primary LLM rate limit -> fallback to local Qwen 7B
        setScenarioState({
          model: 'Qwen 7B (Fallback)',
          latestTime: 'Just now',
          newMessagesCount: 0,
          synthesisTitle: 'Automated Secondary LLM Failover & PA1 Architecture Readiness',
          keyPoints: [
            {
              title: 'Zero-Downtime Failover',
              detail:
                'Secondary Qwen2.5-7B synthesized 22 delta messages without dropped events after Gemini 429 quota alert.',
            },
            {
              title: 'Overleaf Document Sync',
              detail:
                'Resolved LaTeX compilation warnings and updated bibtex author references for PA1 submission.',
            },
            {
              title: 'Container Networking',
              detail:
                'Confirmed Docker Compose port bindings for FastAPI (8000) and SQL Server (1433) over Tailscale.',
            },
          ],
          smartItems: [
            {
              id: 'AI-FALLBACK',
              title: 'Qwen2.5-7B Local Endpoint',
              meta: 'Synthesized 22 messages · Zero errors',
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
        });
        showToast('Gemini rate limit exceeded. Automatically synthesized via local Qwen2.5-7B fallback.', 'success');
      } else {
        // Scenario 5 Flow B: Gemini Flash incremental success
        setScenarioState({
          model: 'Flash',
          latestTime: 'Just now',
          newMessagesCount: 0,
          synthesisTitle: 'Sprint 1 Scope Locked & Crawler Cursor Pagination Approved',
          keyPoints: [
            {
              title: 'SLA Adjusted',
              detail:
                'Granted 3-hour extension to Tuan Anh for prototype review without impacting Friday cutoff.',
            },
            {
              title: 'Crawler Pagination',
              detail:
                'Implemented cursor pagination with backoff, eliminating Discord 429 gateway rate-limit spikes.',
            },
            {
              title: 'Rework Synchronized',
              detail:
                "Closed TASK-102-R1 rework loop with Phat's updated interview synthesis artifact.",
            },
          ],
          smartItems: [COMMON_CHIPS.devView1, COMMON_CHIPS.taskRework, COMMON_CHIPS.docPA0],
          unresolvedIssues: [
            'Monitor Discord bot webhook connection stability across network reconnects.',
          ],
        });
        showToast('Incremental summary generated with Gemini 1.5 Flash (14 new messages merged).', 'success');
      }
    }, 600);
  };

  const handleSmartItemClick = (item: SmartItem) => {
    if (item.type === 'diagram') {
      setShowDiagramModal(true);
      return;
    }
    setActiveSmartItem(item);
    showToast(item.actionPrompt, 'info');
  };

  return (
    <>
      {/* Temporary Scenario 5 Demo Script Selector */}
      <div className="scenario-demo-bar">
        <span className="scenario-demo-label">
          <Icon name="info" size={13} />
          <span>Demo Scenario 5 Scripts:</span>
        </span>
        <div className="scenario-demo-actions">
          <button
            type="button"
            className={cn('demo-script-btn', activeScript === 'up_to_date' && 'active')}
            onClick={() => selectScript('up_to_date')}
            title="Demonstrate Scenario 5: No new messages found since latest checkpoint"
          >
            Flow A: 0 Delta (Up-to-date)
          </button>
          <button
            type="button"
            className={cn('demo-script-btn', activeScript === 'new_gemini' && 'active')}
            onClick={() => selectScript('new_gemini')}
            title="Demonstrate Scenario 5: 14 new messages processed with primary model Gemini Flash"
          >
            Flow B: 14 New Msgs (Gemini Flash)
          </button>
          <button
            type="button"
            className={cn('demo-script-btn', activeScript === 'fallback_qwen' && 'active')}
            onClick={() => selectScript('fallback_qwen')}
            title="Demonstrate Scenario 5: Rate limit fallback to local secondary model Qwen 7B"
          >
            Flow C: Fallback (Qwen 7B)
          </button>
        </div>
      </div>

      <Panel className="summary-card">
        {/* Header: Title with Clay icon is the primary button */}
        <div className="summary-card-header">
          <button
            type="button"
            className={cn(
              'summary-title-btn',
              scenarioState.newMessagesCount > 0 ? 'has-unread' : 'is-up-to-date',
              isSummarizing && 'is-summarizing',
            )}
            onClick={handleSummarize}
            disabled={isSummarizing}
            title={
              scenarioState.newMessagesCount > 0
                ? `Click to summarize ${scenarioState.newMessagesCount} new messages`
                : 'Conversation is up-to-date (click to re-verify)'
            }
          >
            <div className="summary-title-bubble">
              <Icon
                name="clayDocSummary"
                size={24}
                className={cn(isSummarizing && 'summary-icon-spin')}
              />
            </div>

            <span className="summary-title-text">
              {isAll
                ? `${projects.find((p) => projectIds.includes(p.id))?.name ?? ''} · AI Conversation Summary`
                : 'AI Conversation Summary'}
            </span>

            {scenarioState.newMessagesCount > 0 && (
              <span className="summary-title-badge">
                {scenarioState.newMessagesCount} new
              </span>
            )}
          </button>

          <div className="summary-card-meta">
            <button
              type="button"
              className={cn('summary-details-btn', showDetails && 'active')}
              onClick={() => setShowDetails((prev) => !prev)}
              title="Show or hide sync status and unresolved monitoring"
            >
              <span>{showDetails ? 'Hide details' : 'Details'}</span>
              <Icon
                name="chevronDown"
                size={14}
                className={cn('summary-details-chevron', showDetails && 'rotate')}
              />
            </button>
          </div>
        </div>

        {/* Minimalist Synthesis Body */}
        <div className="summary-synthesis-heading">
          <span className="summary-synthesis-dot" />
          <span>{scenarioState.synthesisTitle}</span>
        </div>

        {/* 3 Numbered Key Takeaways */}
        <ol className="summary-minimal-list">
          {scenarioState.keyPoints.map((pt, idx) => (
            <li key={idx}>
              <strong>{pt.title}: </strong>
              <span>{pt.detail}</span>
            </li>
          ))}
        </ol>

        {/* Compact Smart Chips Row */}
        {scenarioState.smartItems.length > 0 && (
          <div className="summary-chips-row">
            {scenarioState.smartItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="summary-chip"
                onClick={() => handleSmartItemClick(item)}
                title={item.actionPrompt}
              >
                <Icon name={item.icon} size={12} />
                <span>{item.title}</span>
                <Icon name="arrowUpRight" size={11} className="summary-chip-arrow" />
              </button>
            ))}
          </div>
        )}

        {/* Collapsible Details: Sync metadata & Blockers */}
        {showDetails && (
          <div className="summary-details-section">
            <div className="summary-details-meta">
              <span className="summary-time-text">
                Synced {scenarioState.latestTime}
              </span>

              <Tag tone={scenarioState.newMessagesCount > 0 ? 'amber' : 'green'} style={{ fontSize: 10, padding: '1px 7px' }}>
                {scenarioState.newMessagesCount > 0
                  ? `${scenarioState.newMessagesCount} new msgs pending`
                  : `Up-to-date · ${scenarioState.model}`}
              </Tag>
            </div>

            {scenarioState.unresolvedIssues.length > 0 && (
              <div className="summary-block" style={{ marginTop: 4 }}>
                <span className="summary-block-heading warning">
                  <Icon name="alert" size={11} /> Unresolved / Monitoring
                </span>
                <ul className="summary-list">
                  {scenarioState.unresolvedIssues.map((issue, idx) => (
                    <li key={idx}>{issue}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Panel>

      {/* Full Diagram Inspect Modal */}
      {showDiagramModal && (
        <Modal
          open={showDiagramModal}
          onClose={() => setShowDiagramModal(false)}
          title="UniFlow System Architecture: Development View 1"
          subtitle="Section 3.2.1 — Tam's Approved Revision for PA0 / PA1 Documentation"
          icon="layers"
          maxWidth={880}
          footer={
            <div className="row" style={{ width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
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
            <div style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border)', background: '#ffffff' }}>
              <img
                src="/diagrams/development-view-1.svg"
                alt="UniFlow System Architecture Development View 1"
                style={{ width: '100%', height: 'auto', display: 'block' }}
              />
            </div>
            <p className="text-muted text-xs" style={{ margin: 0, lineHeight: 1.5 }}>
              Separates Presentation (React 18 SPA + Zustand), Application Core (FastAPI TaskService &amp; AIExtractionService), External Adapters (Discord, Telegram, Gemini, Qwen), and Storage (SQL Server via Tailscale VPN, Cloudflare R2).
            </p>
          </div>
        </Modal>
      )}

      {/* Smart Item Detail Modal */}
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
                Dismiss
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
                  Go to Kanban Board
                </Button>
              )}
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '4px 0' }}>
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <span className="text-xs text-muted">Artifact Type:</span>
              <Tag tone="klein" style={{ fontSize: 10, textTransform: 'uppercase' }}>
                {activeSmartItem.type}
              </Tag>
            </div>
            <p style={{ fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5, margin: 0 }}>
              {activeSmartItem.detailBody}
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}
