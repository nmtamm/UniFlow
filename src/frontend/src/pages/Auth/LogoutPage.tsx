import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, Icon, Tag } from '@/components/ui';
import '@/features/auth';
import { useSession } from '@/hooks/useSession';

interface LogoutState {
  name: string;
  role: string;
  project: string;
}

/** Ends the session when opened, then offers to sign in again. */
export function LogoutPage() {
  const navigate = useNavigate();
  const { session, signOut } = useSession();
  const state = useLocation().state as LogoutState | null;

  useEffect(() => {
    if (session) signOut();
  }, [session, signOut]);

  return (
    <div className="auth-screen">
      <div className="logout-card">
        <div className="logout-icon">
          <Icon name="logout" size={28} strokeWidth={2.4} />
        </div>
        <Tag tone="green">Session closed</Tag>
        <h1>You have been logged out</h1>
        <p className="text-muted" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
          {state ? (
            <>
              Your workspace session for{' '}
              <strong>
                {state.name} ({state.role})
              </strong>{' '}
              has been saved and secured.
            </>
          ) : (
            'Your workspace session has been saved and secured.'
          )}
        </p>
        <dl className="logout-summary">
          <div>
            <dt>Last active project</dt>
            <dd>{state?.project ?? '—'}</dd>
          </div>
          <div>
            <dt>Sprint sync</dt>
            <dd>
              <Tag tone="green" style={{ fontSize: 9.5 }}>
                Saved
              </Tag>
            </dd>
          </div>
          <div>
            <dt>Inactivity monitor</dt>
            <dd style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>Paused</dd>
          </div>
        </dl>
        <div className="stack-sm">
          <Button variant="primary" size="md" block onClick={() => navigate('/login')}>
            Sign in again
          </Button>
          <Button size="base" block onClick={() => navigate('/register')}>
            Register new account
          </Button>
        </div>
      </div>
    </div>
  );
}
