import { Navigate, useParams, useSearchParams } from 'react-router-dom';

/**
 * `/manage/:taskId` now sends the person to the task board with that task open.
 *
 * This route used to render its own copy of a task — a second layout, with a different set
 * of fields from the board's dialog and no way to act on the task's status. Nothing links
 * here any more (notifications go straight to `/tasks?taskId=…`), so rather than keep a
 * second rendering of a task alive for old bookmarks, the route forwards to the one dialog
 * every task opens in, carrying the focused feedback along.
 */
export function ManageTaskPage() {
  const { taskId } = useParams();
  const [searchParams] = useSearchParams();

  const next = new URLSearchParams();
  if (taskId) next.set('taskId', taskId);
  const projectId = searchParams.get('projectId');
  if (projectId) next.set('projectId', projectId);
  const feedback = searchParams.get('feedback');
  if (feedback) next.set('feedback', feedback);

  return <Navigate to={`/tasks?${next.toString()}`} replace />;
}
