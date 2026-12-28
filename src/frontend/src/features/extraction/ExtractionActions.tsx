import { Button } from '@/components/ui';
import { useExtractionStatus } from './useExtraction';

/** Top-bar action on the Task extraction screen: managers extract again, members refresh. */
export function ExtractTasksButton() {
  const { isManager, enabled, isExtracting, triggerExtraction } =
    useExtractionStatus();

  return (
    <Button
      size="sm"
      variant={isManager ? 'primary' : 'ghost'}
      icon={isManager ? 'sparkles' : 'refresh'}
      spinning={isExtracting}
      disabled={!enabled || isExtracting}
      onClick={triggerExtraction}
    >
      {isManager
        ? isExtracting
          ? 'Extracting…'
          : 'Extract new tasks'
        : 'Refresh'}
    </Button>
  );
}