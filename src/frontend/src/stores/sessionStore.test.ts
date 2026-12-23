import { afterEach, expect, it, vi } from 'vitest';
import { avatarColorFor } from '@/utils/account';
import { readStoredSession } from './sessionStore';

afterEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllEnvs());

it('recomputes a legacy avatar color', () => {
    const stored = { role: 'member', member: { id: '1', name: 'Alice', avatarColor: 'legacy' } };
    sessionStorage.setItem('uniflow.session', JSON.stringify(stored));
    expect(readStoredSession()).toEqual({ ...stored, member: { ...stored.member, avatarColor: avatarColorFor('Alice') } });
});

it('rejects malformed stored sessions', () => {
    expect(readStoredSession()).toBeNull();
    sessionStorage.setItem('uniflow.session', '{');
    expect(readStoredSession()).toBeNull();
    sessionStorage.setItem('uniflow.session', JSON.stringify({ role: 'member', member: {} }));
    expect(readStoredSession()).toBeNull();
});

it('preserves prototype session colors', async () => {
    vi.stubEnv('MODE', 'prototype');
    vi.resetModules();
    const { readStoredSession: readPrototypeSession } = await import('./sessionStore');
    const stored = { role: 'member', member: { name: 'Alice', avatarColor: 'chosen' } };
    sessionStorage.setItem('uniflow.prototype.session', JSON.stringify(stored));
    expect(readPrototypeSession()).toEqual(stored);
});