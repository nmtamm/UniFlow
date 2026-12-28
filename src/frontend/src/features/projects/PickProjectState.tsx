import { useNavigate } from 'react-router-dom';
import { Button, EmptyState } from '@/components/ui';

/** Stands in for a project screen while the Invitations view is selected. */
export function PickProjectState() {
  const navigate = useNavigate();
  return (
    <EmptyState
      mascot="leo"
      title="Pick a project first"
      description="Choose one in the switcher at the top of the sidebar."
      action={
        <Button size="sm" onClick={() => navigate('/notifications')}>
          View invitations
        </Button>
      }
    />
  );
}
