import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui';
import { LoginForm, RegisterForm } from '@/features/auth';
import { useSession } from '@/hooks/useSession';

type Mode = 'login' | 'register';

const HEADINGS: Record<Mode, string> = {
  login: 'Welcome back to UniFlow',
  register: 'Create your UniFlow account',
};

export function AuthPage({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const { session } = useSession();

  return (
    <div className="auth-screen">
      <div className="auth-shell">
        <div className="auth-form">
          <div className="row-between">
            <h2>{HEADINGS[mode]}</h2>
            {session && (
              <Button size="xs" onClick={() => navigate('/dashboard')}>
                Back to workspace
              </Button>
            )}
          </div>
          {mode === 'login' ? <LoginForm /> : <RegisterForm />}
        </div>
      </div>
    </div>
  );
}
