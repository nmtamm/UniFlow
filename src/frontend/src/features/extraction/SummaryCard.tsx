import { useState } from 'react';
import { Button, Icon, Panel, RichText, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { cn } from '@/utils/cn';
import { useSummaries } from './useExtraction';

type ScenarioScript = 'up_to_date' | 'new_gemini' | 'fallback_qwen';

interface ScenarioState {
  model: string;
  latestTime: string;
  newMessagesCount: number;
  text: string;
  keyDecisions: string[];
  unresolvedIssues: string[];
}

const SCENARIOS: Record<ScenarioScript, ScenarioState> = {
  up_to_date: {
    model: 'Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 0,
    text: 'Incremental synthesis: Team finalized the **PA0 Overleaf template**, designated **Gemini 1.5 Flash** as primary extraction engine, and confirmed all Sprint 1 tasks for development review.',
    keyDecisions: [
      'Initialized PA0 Overleaf document structure with LaTeX sections.',
      'Adopted Gemini 1.5 Flash for task extraction.',
      'Configured sprint board workflow across 4 core statuses.',
    ],
    unresolvedIssues: [
      'Monitor local GPU memory overhead for local inference.',
    ],
  },
  new_gemini: {
    model: 'Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 14,
    text: 'Checkpoint from 2026-10-21 14:30. 14 new channel messages pending incremental synthesis.',
    keyDecisions: [
      'Initialized PA0 Overleaf document structure with LaTeX sections.',
      'Adopted Gemini 1.5 Flash for task extraction.',
    ],
    unresolvedIssues: [
      '14 unread messages arrived since checkpoint.',
    ],
  },
  fallback_qwen: {
    model: 'Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 22,
    text: 'Checkpoint from 2026-10-21 14:30. 22 unread messages pending synthesis (Simulating Gemini rate limit fallback).',
    keyDecisions: [
      'Initialized PA0 Overleaf document structure with LaTeX sections.',
    ],
    unresolvedIssues: [
      'High traffic load: Gemini API rate limit threshold triggered.',
    ],
  },
};

/**
 * Intelligent Chat Summarization card (Scenario 5).
 * Renders the latest incremental synthesis with collapsible details, conditional Summarize button,
 * and temporary demo script switches for testing each Scenario 5 alternative flow.
 */
export function SummaryCard() {
  const { isManager } = useRole();
  const { projectIds, projects, isAll } = useProjectScope();
  const { data: summaries = {} } = useSummaries();
  const showToast = useToast();

  const [activeScript, setActiveScript] = useState<ScenarioScript>('up_to_date');
  const [showDetails, setShowDetails] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [scenarioState, setScenarioState] = useState<ScenarioState>(SCENARIOS.up_to_date);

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
            <Icon name="clayDocSummary" size={16} />
            <span className="summary-card-title">AI Conversation Summary</span>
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
      // Scenario 5 Alt: No new messages found since latest_summarization_time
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
          text: 'Incremental synthesis via **Qwen2.5-7B local fallback**: Evaluated dialogue dataset, calibrated **r=16** LoRA hyperparameters, and resolved all 22 delta messages.',
          keyDecisions: [
            'Curated and deduplicated dialogue corpus (12k samples).',
            'Selected LoRA rank r=16 with alpha=32 for next run.',
            'Completed offline quantization check on RTX 4090.',
          ],
          unresolvedIssues: [
            'Verify thermal stability under continuous 12-hour training run.',
          ],
        });
        showToast('Gemini rate limit exceeded. Automatically synthesized via local Qwen2.5-7B fallback.', 'success');
      } else {
        // Scenario 5 Flow B: Gemini Flash incremental success
        setScenarioState({
          model: 'Flash',
          latestTime: 'Just now',
          newMessagesCount: 0,
          text: 'Incremental synthesis (merged 14 delta messages): Team resolved **PA0 LaTeX compilation**, locked in **Sprint 1 scope**, and confirmed all extracted action items.',
          keyDecisions: [
            'Resolved LaTeX bibtex citation issues in PA0 draft.',
            'Finalized Sprint 1 milestone target for Oct 24, 23:59.',
            'Confirmed member readiness on all 3 critical path tasks.',
          ],
          unresolvedIssues: [],
        });
        showToast('Incremental summary generated with Gemini 1.5 Flash (14 new messages merged).', 'success');
      }
    }, 600);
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
        {/* Header: Title with Clay icon on left; timestamp, Details toggle, and Summarize button on right */}
        <div className="summary-card-header">
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <Icon name="clayDocSummary" size={16} />
            <span className="summary-card-title">
              {isAll ? `${projects.find((p) => projectIds.includes(p.id))?.name ?? ''} · AI Conversation Summary` : 'AI Conversation Summary'}
            </span>
          </div>

          <div className="summary-card-meta">
            <span className="summary-time-text">
              Synced {scenarioState.latestTime}
            </span>

            <Tag tone={scenarioState.newMessagesCount > 0 ? 'amber' : 'green'} style={{ fontSize: 10, padding: '1px 7px' }}>
              {scenarioState.newMessagesCount > 0
                ? `${scenarioState.newMessagesCount} new msgs`
                : `Up-to-date · ${scenarioState.model}`}
            </Tag>

            {/* Details toggle button */}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setShowDetails((prev) => !prev)}
              title="Show or hide structured key decisions and blockers"
            >
              {showDetails ? 'Hide details ▴' : 'Details ▾'}
            </Button>

            {/* Summarize button: highlighted only when new messages exist, else pale */}
            <Button
              size="xs"
              variant={scenarioState.newMessagesCount > 0 ? 'primary' : 'ghost'}
              className={scenarioState.newMessagesCount === 0 ? 'btn-pale' : undefined}
              spinning={isSummarizing}
              disabled={isSummarizing}
              onClick={handleSummarize}
              title={scenarioState.newMessagesCount > 0 ? 'Synthesize new messages into summary' : 'Conversation is already up to date'}
            >
              Summarize
              {scenarioState.newMessagesCount > 0 && (
                <span className="summarize-badge">{scenarioState.newMessagesCount} new</span>
              )}
            </Button>
          </div>
        </div>

        {/* Narrative synthesis */}
        <p className="summary-card-text" style={{ marginTop: 8, marginBottom: 0 }}>
          <RichText text={scenarioState.text} />
        </p>

        {/* Collapsible Key Decisions & Blockers (Scenario 5 Details) */}
        {showDetails && (
          <div className="summary-decisions-grid">
            {scenarioState.keyDecisions.length > 0 && (
              <div className="summary-block">
                <span className="summary-block-heading">
                  <Icon name="check" size={11} strokeWidth={3} /> Key Decisions
                </span>
                <ul className="summary-list">
                  {scenarioState.keyDecisions.map((decision, idx) => (
                    <li key={idx}>{decision}</li>
                  ))}
                </ul>
              </div>
            )}
            {scenarioState.unresolvedIssues.length > 0 && (
              <div className="summary-block">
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
    </>
  );
}
