import { useRef, useState } from 'react';
import { taskApiError } from '@/services/api/tasks';

export function useBoardRequest(fallback: string) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: () => Promise<unknown>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(taskApiError(error, fallback));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return { run, busy, error, clearError: () => setError('') };
}
