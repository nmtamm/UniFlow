import { useState, type FocusEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLogo, Button } from '@/components/ui';
import { AuthMascotStage, LoginForm, RegisterForm, type AuthMascotMood } from '@/features/auth';
import { useSession } from '@/hooks/useSession';

type Mode = 'login' | 'register';

const HEADINGS: Record<Mode, string> = {
  login: 'Welcome back to UniFlow',
  register: 'Create your UniFlow account',
};

export function AuthPage({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const { session } = useSession();
  const [mood, setMood] = useState<AuthMascotMood>('idle');

  const handleFormFocusCapture = (e: FocusEvent<HTMLDivElement>) => {
    const target = e.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.type === 'password') {
      setMood('password_hidden');
    } else if (target.id.toLowerCase().includes('password')) {
      setMood('password_visible');
    } else {
      setMood('typing');
    }
  };

  const handleFormBlurCapture = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setMood('idle');
    }
  };

  return (
    <div className="auth-screen">
      <AuthMascotStage mode={mode} mood={mood} />
      <div className="auth-form-pane">
        <div
          className="auth-form"
          onFocusCapture={handleFormFocusCapture}
          onBlurCapture={handleFormBlurCapture}
        >
          <div className="auth-mobile-brand">
            <BrandLogo size="sm" subtitle="Workspace" />
          </div>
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
