import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  parseTaskSpotlightIds,
  parseTaskSpotlightSource,
  TASK_SPOTLIGHT_PARAM,
  TASK_SPOTLIGHT_SOURCE_PARAM,
  type TaskSpotlightSource,
} from '@/utils/task';

/** How long the cards stay marked. Keep in step with the animation in taskSpotlight.css. */
export const TASK_SPOTLIGHT_MS = 3500;

export interface TaskSpotlight {
  ids: ReadonlySet<number>;
  source: TaskSpotlightSource;
}

/**
 * Marks the tasks named in `?spotlight=` for one short window after arrival.
 *
 * The ids leave the URL straight away: the mark answers an action the person just took, so a
 * refresh or a Back should not replay it. The window itself only starts once `ready` is true,
 * so a board that takes a moment to load still gets its full three beats.
 */
export function useTaskSpotlight(ready: boolean): TaskSpotlight | null {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get(TASK_SPOTLIGHT_PARAM);
  const rawSource = searchParams.get(TASK_SPOTLIGHT_SOURCE_PARAM);
  const [spotlight, setSpotlight] = useState<TaskSpotlight | null>(null);

  useEffect(() => {
    const ids = parseTaskSpotlightIds(raw);
    if (ids.length === 0) return;
    setSpotlight({ ids: new Set(ids), source: parseTaskSpotlightSource(rawSource) });
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete(TASK_SPOTLIGHT_PARAM);
        next.delete(TASK_SPOTLIGHT_SOURCE_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [raw, rawSource, setSearchParams]);

  useEffect(() => {
    if (!spotlight || !ready) return;
    const timer = setTimeout(() => setSpotlight(null), TASK_SPOTLIGHT_MS);
    return () => clearTimeout(timer);
  }, [spotlight, ready]);

  return spotlight;
}
