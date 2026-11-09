import { useState } from 'react';
import { useToast } from '@/hooks/useToast';
import type { Scenario6Key } from '@/services/api';
import { cn } from '@/utils/cn';
import { useExtractedTaskActions } from './useExtraction';

const SCRIPTS: Array<{ value: Scenario6Key; label: string; hint: string; loaded: string }> = [
  {
    value: 'flow_a',
    label: '3 clear tasks',
    hint: 'Scenario 6, basic flow: three candidates with complete details',
    loaded: 'Loaded demo: 3 clear tasks.',
  },
  {
    value: 'alt_1',
    label: 'Missing details',
    hint: 'Scenario 6, alternative 1: some tasks have no assignee or deadline',
    loaded: 'Loaded demo: tasks with missing assignees and deadlines.',
  },
  {
    value: 'alt_2',
    label: 'No tasks found',
    hint: 'Scenario 6, alternative 2: the messages contain no tasks',
    loaded: 'Loaded demo: no tasks found.',
  },
];

/** Scenario 6 demo controls, kept below the review list. */
export function ExtractionDemoBar() {
  const [active, setActive] = useState<Scenario6Key>('flow_a');
  const { setScenario } = useExtractedTaskActions();
  const showToast = useToast();

  const choose = (script: (typeof SCRIPTS)[number]) => {
    setActive(script.value);
    setScenario.mutate(script.value, { onSuccess: () => showToast(script.loaded, 'info') });
  };

  return (
    <div className="summary-demo" role="group" aria-label="Demo scenario">
      <span className="summary-demo-label">Demo scenario</span>
      {SCRIPTS.map((script) => (
        <button
          key={script.value}
          type="button"
          className={cn('summary-demo-btn', active === script.value && 'active')}
          aria-pressed={active === script.value}
          title={script.hint}
          onClick={() => choose(script)}
        >
          {script.label}
        </button>
      ))}
    </div>
  );
}
