// Watches the project's own AI keys for the moment the last of them runs out of quota.
import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { api, queryKeys } from '@/services/api';
import { quotaRanOut, type KeysSnapshot } from './logic';

/** How often the keys are re-read when the flag says nothing. Two minutes. */
export const AI_QUOTA_WATCH_DEFAULT_SECONDS = 120;

/**
 * The poll interval in seconds, from `VITE_AI_QUOTA_WATCH_SECONDS`. `0` or `false`
 * turns the watch off entirely; anything unreadable falls back to the default rather
 * than polling at some accidental speed.
 */
export function aiQuotaWatchSeconds(): number {
  const raw = import.meta.env.VITE_AI_QUOTA_WATCH_SECONDS;
  if (raw === undefined || raw === '' || raw === 'false') return 0;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return AI_QUOTA_WATCH_DEFAULT_SECONDS;
  return seconds;
}

/**
 * Tells the manager when this project's own AI keys run dry, because the consequence is
 * silent otherwise: the database sends `llm_cooldown_minutes` and
 * `max_messages_per_llm_run` back to their defaults the moment no key has quota, and a
 * manager who had set a 5-minute cooldown would otherwise find out from behaviour.
 *
 * Mounted once, app-wide, so the news arrives wherever the manager happens to be, not
 * only on the settings screen. Members are not polled: they cannot change these limits
 * and cannot add a key.
 *
 * The pop-up is for **quota running out**, not for a manager removing their own last
 * key — that is a deliberate act whose consequence the keys card already states. The
 * two are told apart by the key ids: a drained key is still in the list.
 */
export function useAiQuotaWatch() {
  const { isManager, project_id } = useRole();
  const projectId = Number(project_id);
  const seconds = aiQuotaWatchSeconds();
  const watching = isManager && Number.isInteger(projectId) && projectId > 0 && seconds > 0;
  const { openModal } = useModals();
  const queryClient = useQueryClient();

  // The same query key the keys card uses, so the two share one cache entry and this
  // watch costs one request per interval rather than a second stream of them.
  const { data } = useQuery({
    queryKey: queryKeys.projectApiKeys(projectId),
    queryFn: () => api.projectApiKey.listProjectApiKeys(projectId),
    enabled: watching,
    refetchInterval: seconds * 1000,
    refetchIntervalInBackground: false,
  });

  /** The previous reading, and which project it was of. */
  const last = useRef<{ projectId: number; snapshot: KeysSnapshot } | null>(null);
  /** Projects already announced, so the pop-up does not return every interval. */
  const announced = useRef(new Set<number>());

  useEffect(() => {
    if (!watching || !data) return;
    const snapshot: KeysSnapshot = {
      limitsUnlocked: data.limitsUnlocked,
      keyIds: data.keys.map((key) => key.id),
    };
    const previous = last.current;
    last.current = { projectId, snapshot };

    // Quota that came back re-arms the warning for next time.
    if (snapshot.limitsUnlocked) {
      announced.current.delete(projectId);
      return;
    }
    const sameProject = previous && previous.projectId === projectId;
    if (!quotaRanOut(sameProject ? previous.snapshot : null, snapshot)) return;
    if (announced.current.has(projectId)) return;

    announced.current.add(projectId);
    // The server has already reset this project's limits, so the settings screen must
    // not keep showing the values the spent key had bought.
    void queryClient.invalidateQueries({ queryKey: queryKeys.projectSettings(projectId) });
    openModal({ id: 'aiLimitsReset', projectId });
  }, [watching, data, projectId, openModal, queryClient]);
}
