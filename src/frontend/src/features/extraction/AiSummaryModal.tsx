import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/modals';
import { Button, Icon, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import type { SummaryDepth, SummaryModel, SummaryRequest, SummaryScope, Tone } from '@/types';
import { estimateTokens } from './logic';
import { useSummaries } from './useExtraction';
import { useSession } from "@/hooks/useSession";

/** Configure and confirm an LLM summary. Fetching raw messages is free; this costs tokens. */
export function AiSummaryModal({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const user_id = session?.session?.member.id;
  const clean_user_id = user_id?.startsWith('u_') ? user_id.slice(2) : user_id;
  const { projectIds } = useProjectScope(clean_user_id || '');
  const { data: summaries = {} } = useSummaries();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const showToast = useToast();
  const [request, setRequest] = useState<SummaryRequest>({
    scope: 'buffer',
    model: 'Gemini 1.5 Flash',
    depth: 'concise',
  });
  const [customFrom, setCustomFrom] = useState({ date: '2026-10-16', time: '18:00' });
  const [customTo, setCustomTo] = useState({ date: '2026-10-17', time: '14:00' });

  const inScope = projectIds.filter((id) => summaries[id]);
  const buffered = inScope.reduce((sum, id) => sum + summaries[id].bufferedMessages, 0);
  const channels = inScope.map((id) => summaries[id].channel).join(', ');
  const estimate = estimateTokens(request.scope, request.model);

  const run = useMutation({
    mutationFn: async () => {
      const results = await Promise.all(
        inScope.map((id) => api.extraction.runSummary(id, request)),
      );
      return results.reduce((sum, r) => sum + r.tokensUsed, 0);
    },
    onSuccess: (tokens) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.summaries });
      onClose();
      navigate('/extraction');
      showToast(
        `AI summary generated with ${request.model} (${tokens.toLocaleString('en-US')} tokens consumed). Actionable tasks updated!`,
        'success',
      );
    },
  });

  const scopes: Array<{
    value: SummaryScope;
    title: string;
    body: string;
    tone: Tone;
    tokens: string;
  }> = [
      {
        value: 'buffer',
        title: `Recent unread buffer (${buffered} messages in ${channels || 'no channel'})`,
        body: 'Analyzes newly fetched Discord and Telegram chat messages.',
        tone: 'klein',
        tokens: '~1,200 tokens',
      },
      {
        value: '24h',
        title: 'Past 24 hours (all active channels)',
        body: 'Full daily digest covering #general, #development, and #announcements.',
        tone: 'purple',
        tokens: '~2,900 tokens',
      },
      {
        value: 'custom',
        title: 'Custom time window',
        body: 'Focus extraction on a specific sprint meeting or design review:',
        tone: 'ink',
        tokens: '~1,800 tokens',
      },
    ];

  return (
    <Modal
      open
      onClose={onClose}
      icon="star"
      title="Generate AI conversation summary"
      subtitle="Configure message window & model. Summarizes discussions & extracts tasks."
      footer={
        <>
          <div className="row">
            <span className="text-muted text-sm">Estimated usage:</span>
            <Tag tone="green" className="mono" style={{ fontSize: 11 }}>
              ~{estimate.tokens.toLocaleString('en-US')} tokens (${estimate.cost})
            </Tag>
          </div>
          <div className="row">
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="dark"
              onClick={() => run.mutate()}
              disabled={run.isPending || inScope.length === 0}
            >
              {run.isPending ? 'Generating…' : 'Confirm & generate summary'}
            </Button>
          </div>
        </>
      }
    >
      <div className="callout callout-info">
        <Icon name="info" size={18} />
        <div style={{ fontSize: 12, lineHeight: 1.45 }}>
          <strong>Consumes AI tokens:</strong> Raw messages were fetched immediately at zero token
          cost. Generating this summary invokes LLM inference and consumes project tokens.
        </div>
      </div>
      {run.error && <div className="form-error">{run.error.message}</div>}

      <fieldset className="stack-sm" style={{ border: 'none' }}>
        <legend className="field-label" style={{ marginBottom: 6 }}>
          1. Message scope to analyze
        </legend>
        {scopes.map((s) => (
          <label key={s.value} className="check-item scope-option">
            <input
              type="radio"
              name="summary_scope"
              value={s.value}
              checked={request.scope === s.value}
              onChange={() => setRequest((r) => ({ ...r, scope: s.value }))}
            />
            <div style={{ flex: 1 }}>
              <strong>{s.title}</strong>
              <div className="text-muted text-sm">{s.body}</div>
              {s.value === 'custom' && (
                <div className="row" style={{ marginTop: 6 }}>
                  <input
                    type="date"
                    aria-label="From date"
                    value={customFrom.date}
                    onChange={(e) => setCustomFrom((v) => ({ ...v, date: e.target.value }))}
                  />
                  <input
                    type="time"
                    aria-label="From time"
                    value={customFrom.time}
                    onChange={(e) => setCustomFrom((v) => ({ ...v, time: e.target.value }))}
                  />
                  <span className="text-muted text-sm">to</span>
                  <input
                    type="date"
                    aria-label="To date"
                    value={customTo.date}
                    onChange={(e) => setCustomTo((v) => ({ ...v, date: e.target.value }))}
                  />
                  <input
                    type="time"
                    aria-label="To time"
                    value={customTo.time}
                    onChange={(e) => setCustomTo((v) => ({ ...v, time: e.target.value }))}
                  />
                </div>
              )}
            </div>
            <Tag tone={s.tone}>{s.tokens}</Tag>
          </label>
        ))}
      </fieldset>

      <div className="form-grid-2">
        <div>
          <label className="field-label" htmlFor="summary-model">
            2. AI model
          </label>
          <select
            id="summary-model"
            className="w-full"
            value={request.model}
            onChange={(e) => setRequest((r) => ({ ...r, model: e.target.value as SummaryModel }))}
          >
            <option value="Gemini 1.5 Flash">Gemini 1.5 Flash (Fast & high task accuracy)</option>
            <option value="Qwen2.5-7B">Qwen2.5-7B (Local / on-premise fallback)</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="summary-depth">
            3. Output depth
          </label>
          <select
            id="summary-depth"
            className="w-full"
            value={request.depth}
            onChange={(e) => setRequest((r) => ({ ...r, depth: e.target.value as SummaryDepth }))}
          >
            <option value="concise">Concise summary + task extraction</option>
            <option value="detailed">In-depth technical breakdown</option>
            <option value="tasks_only">Task extraction only</option>
          </select>
        </div>
      </div>
    </Modal>
  );
}
