import { useNavigate } from 'react-router-dom';
import { Button, StepTabs } from '@/components/ui';
import { AuthBrandPane, LoginForm, RegisterForm } from '@/features/auth';
import { useSession } from '@/hooks/useSession';

type Mode = 'login' | 'register';

const COPY: Record<Mode, { heading: string; sub: string }> = {
  login: {
    heading: 'Welcome back to UniFlow',
    sub: 'Sign in with your university or workspace credentials',
  },
  register: {
    heading: 'Create your UniFlow account',
    sub: 'Register your student profile and connect your project channels',
  },
};

export function AuthPage({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const { session } = useSession();

  return (
    <div className="auth-screen">
      <div className="auth-shell">
        <AuthBrandPane />
        <div className="auth-form">
          <div className="row-between">
            <div>
              <h2>{COPY[mode].heading}</h2>
              <div className="text-muted" style={{ fontSize: 12, marginTop: 2 }}>
                {COPY[mode].sub}
              </div>
            </div>
            {session && (
              <Button size="xs" onClick={() => navigate('/dashboard')}>
                Back to workspace
              </Button>
            )}
          </div>
          <StepTabs
            stretch
            label="Sign in or register"
            value={mode}
            onChange={(next) => navigate(next === 'login' ? '/login' : '/register')}
            tabs={[
              { value: 'login', label: 'Log in' },
              { value: 'register', label: 'Register account' },
            ]}
          />
          {mode === 'login' ? <LoginForm /> : <RegisterForm />}
        </div>
      </div>
    </div>
  );
}
