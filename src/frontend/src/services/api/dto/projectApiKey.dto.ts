// Wire shapes for prepared_docs/api-contract/project-api-key-contract.md.
import type { ProjectApiKey, ProjectApiKeyState, ProjectApiKeys } from '@/types';

export interface ProjectApiKeyQuotaResponse {
  limit: number;
  remaining: number;
  checked_at: string;
}

export interface ProjectApiKeyResponse {
  id: number;
  provider: string;
  state: ProjectApiKeyState;
  key_hint: string;
  added_at: string;
  quota: ProjectApiKeyQuotaResponse | null;
}

export interface ProjectApiKeysResponse {
  project_id: number;
  limits_unlocked: boolean;
  keys: ProjectApiKeyResponse[];
}

/** The body a POST carries. The server trims and caps it at 500 characters. */
export interface ProjectApiKeyRequest {
  api_key: string;
}

const STATES: readonly ProjectApiKeyState[] = ['active', 'exhausted', 'invalid'];

function toProjectApiKey(res: ProjectApiKeyResponse): ProjectApiKey {
  return {
    id: res.id,
    provider: res.provider,
    // An unrecognised state must not be treated as usable.
    state: STATES.includes(res.state) ? res.state : 'invalid',
    keyHint: res.key_hint,
    addedAt: res.added_at,
    quota: res.quota
      ? {
          limit: res.quota.limit,
          remaining: res.quota.remaining,
          checkedAt: res.quota.checked_at,
        }
      : null,
  };
}

export function toProjectApiKeys(res: ProjectApiKeysResponse): ProjectApiKeys {
  const keys = (res.keys ?? []).map(toProjectApiKey);
  return {
    projectId: res.project_id,
    keys,
    // No active key can unlock the limits, whatever the server says.
    limitsUnlocked: Boolean(res.limits_unlocked) && keys.some((key) => key.state === 'active'),
  };
}

/**
 * The body `POST /api/ai-keys/validate` carries. `provider` is optional; the server
 * defaults it to `gemini`, the only provider UniFlow supports today.
 */
export interface ApiKeyValidateRequest {
  api_key: string;
  provider?: string;
}

/** What the server's probe of the provider found. */
export interface ApiKeyValidateResponse {
  valid: boolean;
  state: ProjectApiKeyState;
  provider: string;
  key_hint: string;
  detail: string;
  code?: string | null;
}

/** The same verdict in client shape. Never carries the key, only its hint. */
export interface ApiKeyVerdict {
  /** True when the provider recognised the key, quota aside. */
  valid: boolean;
  state: ProjectApiKeyState;
  provider: string;
  keyHint: string;
  /** A sentence written for the person, ready to show. */
  detail: string;
  code: string | null;
}

export function toApiKeyVerdict(res: ApiKeyValidateResponse): ApiKeyVerdict {
  const state = STATES.includes(res.state) ? res.state : 'invalid';
  return {
    // An unrecognised state must never read as usable, whatever `valid` says.
    valid: Boolean(res.valid) && state !== 'invalid',
    state,
    provider: res.provider || 'gemini',
    keyHint: res.key_hint ?? '',
    detail: res.detail || 'Google did not accept this key.',
    code: res.code ?? null,
  };
}
