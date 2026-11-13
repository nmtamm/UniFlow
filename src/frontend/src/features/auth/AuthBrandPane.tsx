import { Button } from '@/components/ui';
import { api } from '@/services/api';
import type { Role } from '@/types';
import { useSignIn } from './useSignIn';

const FEATURES = [
  ['Team calendar dashboard', 'Inspect ongoing and queued tasks across project deadlines.'],
  [
    'AI task division and 4-stage board',
    'Parent-child rework tracking with sprint flow organization.',
  ],
  ['Activity check-in prompts', 'Automated nudges when assigned tasks need confirmation.'],
];

export function AuthBrandPane() {
  const demo = useSignIn((role: Role) => api.auth.loginAsDemo(role));
  return (
    <div className="auth-brand">
      <div>
        <div className="auth-brand-chip">
          <span />
          UniFlow Workspace
        </div>
        <h1>Turn noisy group chats into structured sprint execution.</h1>
        <p>
          Designed for software engineering teams. Summarize channel discussions, confirm roles, and
          coordinate 4-stage tasks on a shared project calendar.
        </p>
        <div className="stack-sm">
          {FEATURES.map(([title, body]) => (
            <div key={title} className="auth-feature">
              <div className="auth-feature-title">{title}</div>
              <div className="auth-feature-body">{body}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="auth-demo">
        <div className="auth-demo-label">Demo role presets</div>
        <div className="form-grid-2">
          <Button onClick={() => demo.mutate('manager')} disabled={demo.isPending}>
            Manager (Minh Tam)
          </Button>
          <Button onClick={() => demo.mutate('member')} disabled={demo.isPending}>
            Member (Tuan Anh)
          </Button>
        </div>
      </div>
    </div>
  );
}
