import { useId, useState } from 'react';
import { Button } from '@/components/ui';

export function useTaskDiscard(dirty: boolean, busy: boolean, onClose: () => void) {
  const formId = useId();
  // Remount the choices on each close attempt to replay the animation and focus Keep editing.
  const [closeAttempts, setCloseAttempts] = useState(0);

  const close = () => {
    if (busy) return;
    if (dirty) {
      setCloseAttempts((count) => count + 1);
      return;
    }
    onClose();
  };

  const discardPrompt =
    closeAttempts > 0 ? (
      <div
        key={closeAttempts}
        className="task-discard-prompt"
        role="group"
        aria-labelledby={`${formId}-discard`}
      >
        <span id={`${formId}-discard`} className="text-[14px] font-semibold text-ink">
          Discard your changes?
        </span>
        <div className="task-discard-actions">
          <Button size="md" autoFocus onClick={() => setCloseAttempts(0)}>
            Keep editing
          </Button>
          <Button size="md" variant="red" onClick={onClose}>
            Discard
          </Button>
        </div>
      </div>
    ) : null;

  return { close, discardPrompt };
}
