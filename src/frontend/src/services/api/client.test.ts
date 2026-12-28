import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('live API configuration', () => {
  it.each(['', '   '])('uses same-origin /api via the proxy when base URL is %j', async (base) => {
    vi.stubEnv('VITE_API_BASE_URL', base);
    vi.resetModules();
    const { apiRoot, request } = await import('./client');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
    vi.stubGlobal('fetch', fetchMock);
    expect(apiRoot).toBe('/api');
    await expect(request('/api/health')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith('/api/health', expect.any(Object));
    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(request('/api/health')).rejects.toThrow('offline');
  });

  it.each(['http://localhost:8000', 'http://localhost:8000/api/'])('normalizes configured URL %s', async (base) => {
    vi.stubEnv('VITE_API_BASE_URL', base);
    vi.resetModules();
    const { apiRoot } = await import('./client');
    expect(apiRoot).toBe('http://localhost:8000/api');
  });

  it('does not generate a bearer token from a user ID', async () => {
    vi.resetModules();
    const { useSessionStore } = await import('@/stores/sessionStore');
    const { sessionConfig } = await import('./client');
    useSessionStore.getState().setSession({
      role: 'manager',
      member: { id: 7, name: 'manager', fullName: 'Manager', initials: 'M', avatarColor: '' },
    });
    expect(sessionConfig().headers.Authorization).toBeUndefined();
    useSessionStore.getState().setSession(null);
  });
});
