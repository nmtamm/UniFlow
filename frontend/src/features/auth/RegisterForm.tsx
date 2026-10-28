import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui';
import { api, type RegisterInput } from '@/services/api';
import type { Role } from '@/types';
import { useSignIn } from './useSignIn';

export function RegisterForm() {
  const [form, setForm] = useState<RegisterInput>({
    fullName: '',
    handle: '',
    email: '',
    password: '',
    role: 'member',
  });
  const [channel, setChannel] = useState('');
  const register = useSignIn((input: RegisterInput) => api.auth.register(input));
  const set = (patch: Partial<RegisterInput>) => setForm((f) => ({ ...f, ...patch }));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    register.mutate(form);
  };

  return (
    <form className="stack" onSubmit={onSubmit}>
      {register.error && <div className="form-error">{register.error.message}</div>}
      <div className="form-grid-2">
        <div>
          <label className="field-label" htmlFor="reg-name">
            Full name
          </label>
          <input
            id="reg-name"
            type="text"
            placeholder="e.g. Hoang Duc Hung Phat"
            value={form.fullName}
            onChange={(e) => set({ fullName: e.target.value })}
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor="reg-handle">
            Handle
          </label>
          <input
            id="reg-handle"
            type="text"
            placeholder="24125016 / @hungphat"
            value={form.handle}
            onChange={(e) => set({ handle: e.target.value })}
          />
        </div>
      </div>
      <div>
        <label className="field-label" htmlFor="reg-email">
          University email
        </label>
        <input
          id="reg-email"
          type="email"
          autoComplete="email"
          placeholder="hungphat24125016@student.hcmus.edu.vn"
          value={form.email}
          onChange={(e) => set({ email: e.target.value })}
          required
        />
      </div>
      <div className="form-grid-2">
        <div>
          <label className="field-label" htmlFor="reg-password">
            Password
          </label>
          <input
            id="reg-password"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => set({ password: e.target.value })}
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor="reg-role">
            Default role
          </label>
          <select
            id="reg-role"
            value={form.role}
            onChange={(e) => set({ role: e.target.value as Role })}
          >
            <option value="member">Team member</option>
            <option value="manager">Project manager</option>
          </select>
        </div>
      </div>
      <div>
        <label className="field-label" htmlFor="reg-channel">
          Channel link (optional)
        </label>
        <input
          id="reg-channel"
          type="text"
          placeholder="Discord #general or Telegram group"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
        />
      </div>
      <Button type="submit" variant="dark" size="md" block disabled={register.isPending}>
        {register.isPending ? 'Creating account…' : 'Create account'}
      </Button>
    </form>
  );
}
