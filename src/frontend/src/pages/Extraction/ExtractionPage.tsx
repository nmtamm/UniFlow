import { useState } from 'react';
import { Topbar } from '@/components/layout';
import { Icon } from '@/components/ui';
import { ExtractedTaskList } from '@/features/extraction';
import { useExtractedTaskActions } from '@/features/extraction/useExtraction';
import { useToast } from '@/hooks/useToast';
import { type Scenario6Key } from '@/services/api';
import { cn } from '@/utils/cn';

export function ExtractionPage() {
  const [activeScenario, setActiveScenario] = useState<Scenario6Key>('flow_a');
  const { setScenario } = useExtractedTaskActions();
  const showToast = useToast();

  const handleScenarioChange = (scenario: Scenario6Key) => {
    setActiveScenario(scenario);
    setScenario.mutate(scenario, {
      onSuccess: () => {
        const labels: Record<Scenario6Key, string> = {
          flow_a: 'Loaded Flow A: 3 Valid Candidates.',
          alt_1: 'Loaded Alt 1: Ambiguity Flags (Missing assignees & deadlines).',
          alt_2: 'Loaded Alt 2: Zero tasks detected.',
        };
        showToast(labels[scenario], 'info');
      },
    });
  };

  return (
    <div className="page">
      <Topbar title="Task extraction" />
      <div className="page-body narrow">
        {/* Scenario 6 Demos (Outside and above the Task Extraction card) */}
        <div className="scenario-demo-bar">
          <span className="scenario-demo-label">
            <Icon name="info" size={13} />
            <span>Scenario 6 Demos:</span>
          </span>
          <div className="scenario-demo-actions">
            <button
              type="button"
              className={cn('demo-script-btn', activeScenario === 'flow_a' && 'active')}
              onClick={() => handleScenarioChange('flow_a')}
              title="Basic Flow: 3 valid candidates extracted with complete metadata"
            >
              Flow A: 3 Valid Candidates
            </button>
            <button
              type="button"
              className={cn('demo-script-btn', activeScenario === 'alt_1' && 'active')}
              onClick={() => handleScenarioChange('alt_1')}
              title="Alt 1: Ambiguity Handling (Flagged ambiguous assignees & missing deadlines)"
            >
              Alt 1: Ambiguity Flags
            </button>
            <button
              type="button"
              className={cn('demo-script-btn', activeScenario === 'alt_2' && 'active')}
              onClick={() => handleScenarioChange('alt_2')}
              title="Alt 2: Zero Tasks Detected (No actionable tasks found in message stream)"
            >
              Alt 2: Zero Tasks
            </button>
          </div>
        </div>

        {/* Task Extraction card */}
        <ExtractedTaskList />
      </div>
    </div>
  );
}
