import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Topbar } from '@/components/layout';
import { Button } from '@/components/ui';
import { ManageTask } from '@/features/notifications';

export function ManageTaskPage() {
  const { taskId: taskIdParam } = useParams();
  const [searchParams] = useSearchParams();

  const taskId = Number(taskIdParam);
  const focusFeedbackId = searchParams.get('feedback')
    ? Number(searchParams.get('feedback'))
    : null;
  const navigate = useNavigate();
  return (
    <div className="page">
      <Topbar
        title="Manage task"
        actions={
          <Button
            size="sm"
            variant="ghost"
            icon="chevronLeft"
            onClick={() => navigate('/notifications')}
          >
            Notifications
          </Button>
        }
      />
      <div className="page-body summary-page">
        <ManageTask taskId={taskId} focusFeedbackId={focusFeedbackId} />
      </div>
    </div>
  );
}
