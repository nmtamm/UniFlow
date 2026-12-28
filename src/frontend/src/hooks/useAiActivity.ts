import { createContext, useContext } from 'react';

export type AiActivity = {
  projectId: number;
  kind: 'extract' | 'summary' | 'sprint' | 'purpose' | 'review';
  cycleId: string | null;
  targetId: string | null;
  mode: 'generate' | 'polish' | null;
};

export const AiActivityContext = createContext<{ checking: boolean; jobs: AiActivity[] }>({
  checking: false,
  jobs: [],
});

export function useAiActivity(projectId: number, kind: AiActivity['kind'], cycleId?: string) {
  const { checking, jobs } = useContext(AiActivityContext);
  const job = jobs.find((item) =>
    item.projectId === projectId && item.kind === kind &&
    (cycleId === undefined || item.cycleId === cycleId),
  );
  return { checking, job };
}
