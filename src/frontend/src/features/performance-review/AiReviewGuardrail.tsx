import { Button, Icon } from '@/components/ui';

export interface AiReviewGuardrailProps {
  message: string;
  busy?: boolean;
  onUseTaskEvidence?: () => void;
  onDismiss: () => void;
}

export function AiReviewGuardrail({
  message,
  busy = false,
  onUseTaskEvidence,
  onDismiss,
}: AiReviewGuardrailProps) {
  const isInsufficientData = message.toLowerCase().includes('insufficient data');
  const title = isInsufficientData
    ? 'Insufficient data for selected scope'
    : 'Performance review content only';
  const hint = isInsufficientData
    ? 'No tasks were recorded for this member in the selected review timeframe.'
    : 'Describe task outcomes, strengths, or areas to improve, then try again.';

  return (
    <div className="ws-ai-guardrail" role="alert" aria-live="assertive">
      <span className="ws-ai-guardrail-icon" aria-hidden="true">
        <Icon name="shieldAlert" size={18} />
      </span>
      <div className="ws-ai-guardrail-body">
        <strong className="ws-ai-guardrail-title">{title}</strong>
        {!isInsufficientData && <p className="ws-ai-guardrail-reason">{message}</p>}
        <p className="ws-ai-guardrail-hint">{hint}</p>
      </div>
      <div className="ws-ai-guardrail-actions">
        {!isInsufficientData && onUseTaskEvidence && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon="wand"
            disabled={busy}
            onClick={onUseTaskEvidence}
          >
            Use task evidence
          </Button>
        )}
        <button
          type="button"
          className="ws-ai-guardrail-dismiss"
          aria-label="Dismiss notice"
          onClick={onDismiss}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
    </div>
  );
}
