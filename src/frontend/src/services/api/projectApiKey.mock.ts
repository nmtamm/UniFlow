// Preview for the Your own AI keys card, answering the shapes in
// prepared_docs/api-contract/project-api-key-contract.md.
import { AxiosError, AxiosHeaders } from 'axios';
import { respond } from './client';
import type {
  ApiKeyValidateResponse,
  ProjectApiKeyResponse,
  ProjectApiKeysResponse,
} from './dto/projectApiKey.dto';

/** Daily request allowance the preview pretends a fresh Gemini key carries. */
const PREVIEW_QUOTA_LIMIT = 4000;

/** The rotation width the backend already runs, so the preview stops where it does. */
export const PROJECT_API_KEY_LIMIT = 10;

/**
 * Include this anywhere in a preview key to add one that is already out of quota, and
 * the other to see the provider reject it.
 */
const SPENT_KEY_MARKER = 'spent';
const REJECTED_KEY_MARKER = 'nope';

/**
 * The preview stands in for the provider probe, so it decides whether a key is a real
 * Google one — the client no longer guesses. A key under one of the prefixes Google
 * issues (`AIza`, `AQ.`) passes; anything else is refused the way Google would refuse
 * it. The client only screens out what cannot be sent at all.
 */
const GOOGLE_PREFIXES = ['AIza', 'AQ.'];
const SENDABLE_KEY = /^[A-Za-z0-9._-]{20,500}$/;

function looksGoogle(key: string): boolean {
  return GOOGLE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** The `422` cases, which are about the request rather than the key's worth. */
function unsendable(key: string): string | null {
  if (!key) return 'api_key is required.';
  if (key.length > 500) return 'api_key must be 500 characters or fewer.';
  if (!SENDABLE_KEY.test(key)) return 'api_key is not a sendable key.';
  return null;
}

interface MockKeyState extends ProjectApiKeyResponse {
  /** Held only by the preview, so a duplicate paste can be recognised. */
  secret: string;
}

/** Kept per project for the life of the tab, so added keys survive navigating away. */
const states = new Map<number, MockKeyState[]>();
let nextId = 1;

/**
 * Whether a project starts with keys already in it. On in the UI prototype, where the
 * card has to show what it looks like full — nobody can paste a real Gemini key into an
 * offline HTML file — and off everywhere else, so the live app and the tests still start
 * a project with no keys.
 */
function seeded(): boolean {
  return import.meta.env.VITE_PROJECT_API_KEY_SEED === 'true';
}

/** Hours before now, as the ISO timestamp `added_at` carries. */
function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

/**
 * The keys a seeded project opens with: one of every state the card can draw, so the
 * prototype shows the good row, the amber out-of-quota row and the red rejected row
 * side by side, plus a nearly-spent key to show the quota bar part-full.
 *
 * Both shapes Google AI Studio issues are here on purpose — the classic `AIza` key and
 * the newer `AQ.` auth key — because this card used to refuse the second one.
 *
 * Removing the two active rows in the prototype leaves no key with quota, which is how
 * the "limits went back to 1 hour" notice under the list can be seen.
 */
function seedKeys(): Omit<MockKeyState, 'id'>[] {
  const checked = hoursAgo(1);
  return [
    {
      provider: 'gemini',
      state: 'active',
      key_hint: 'AIza…7fQ2',
      added_at: hoursAgo(53),
      quota: { limit: PREVIEW_QUOTA_LIMIT, remaining: 1840, checked_at: checked },
      secret: 'AIzaSyB0dPreviewPreviewPreviewPrev7fQ2',
    },
    {
      provider: 'gemini',
      // Same state as the row above, but nearly spent: the quota bar reads 3% full.
      state: 'active',
      key_hint: 'AQ.A…Lw8c',
      added_at: hoursAgo(30),
      quota: { limit: PREVIEW_QUOTA_LIMIT, remaining: 120, checked_at: checked },
      secret: `AQ.Ab8RN6Preview${'x'.repeat(40)}Lw8c`,
    },
    {
      provider: 'gemini',
      state: 'exhausted',
      key_hint: 'AIza…k90P',
      added_at: hoursAgo(26),
      quota: { limit: PREVIEW_QUOTA_LIMIT, remaining: 0, checked_at: checked },
      secret: 'AIzaSyB0dPreviewPreviewPreviewPrevk90P',
    },
    {
      provider: 'gemini',
      state: 'invalid',
      key_hint: 'AIza…x3Qd',
      added_at: hoursAgo(5),
      // A key the provider refused reports no quota at all, not a quota of zero.
      quota: null,
      secret: 'AIzaSyB0dPreviewPreviewPreviewPrevx3Qd',
    },
  ];
}

/** Drops every added key, so each test starts with none. Called by test/setup.ts. */
export function resetProjectApiKeyMock() {
  states.clear();
  read.clear();
  nextId = 1;
}

function httpError(status: number, detail: string, code?: string): AxiosError {
  const headers = new AxiosHeaders();
  const config = { headers };
  const data = code ? { detail, code } : { detail };
  return new AxiosError(
    detail,
    status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
    config,
    {},
    { data, status, statusText: String(status), headers, config, request: {} },
  );
}

function reject(status: number, detail: string, code?: string): Promise<never> {
  return Promise.reject(httpError(status, detail, code));
}

/** First four and last four characters, the hint the contract returns. */
function hint(apiKey: string): string {
  if (apiKey.length <= 9) return apiKey;
  return `${apiKey.slice(0, 4)}…${apiKey.slice(-4)}`;
}

function keysFor(projectId: number): MockKeyState[] {
  let keys = states.get(projectId);
  if (!keys) {
    // Seeded on first read rather than up front, so ids stay in the one sequence and
    // every project the prototype opens gets its own copy to edit.
    keys = seeded() ? seedKeys().map((key) => ({ ...key, id: nextId++ })) : [];
    states.set(projectId, keys);
  }
  return keys;
}

function collection(projectId: number): ProjectApiKeysResponse {
  const keys = keysFor(projectId);
  return {
    project_id: projectId,
    limits_unlocked: keys.some((key) => key.state === 'active'),
    // The secret stays in the preview; the contract returns only the hint.
    keys: keys.map((key) => ({
      id: key.id,
      provider: key.provider,
      state: key.state,
      key_hint: key.key_hint,
      added_at: key.added_at,
      quota: key.quota,
    })),
  };
}

/**
 * Whether this project's preview keys still have quota, for the settings preview to
 * read. Mirrors `limits_unlocked` in the contract: one `active` key is enough.
 */
export function previewLimitsUnlocked(projectId: number): boolean {
  return keysFor(projectId).some((key) => key.state === 'active');
}

/** Requests the preview takes off every active key on each read after the first. */
const DRAIN_PER_READ = 1000;

/** Projects already read once, so the first read shows the seeded figures untouched. */
const read = new Set<number>();

/**
 * Spends the seeded quota as the card is watched, so a demo can reach the state that
 * matters most and is otherwise unreachable offline: the last key running dry while
 * someone is using the project. Each read after the first takes `DRAIN_PER_READ`
 * requests off every active key and exhausts the ones that hit zero — which flips
 * `limits_unlocked` to false and is what the quota watcher waits for.
 *
 * Only while the seed is on. A project whose keys were added by hand is left alone:
 * nobody wants the key they just pasted to decay.
 */
function drain(projectId: number) {
  if (!seeded()) return;
  if (!read.has(projectId)) {
    read.add(projectId);
    return;
  }
  for (const key of keysFor(projectId)) {
    if (key.state !== 'active' || !key.quota) continue;
    const remaining = Math.max(0, key.quota.remaining - DRAIN_PER_READ);
    key.quota = { ...key.quota, remaining, checked_at: new Date().toISOString() };
    if (remaining === 0) key.state = 'exhausted';
  }
}

export function mockListProjectApiKeys(projectId: number): Promise<ProjectApiKeysResponse> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  drain(projectId);
  return respond(collection(projectId), 160);
}

/** Probes the pasted key the way the live endpoint does, then stores it last. */
export function mockAddProjectApiKey(
  projectId: number,
  apiKey: string,
): Promise<ProjectApiKeysResponse> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  const key = apiKey.trim();
  const malformed = unsendable(key);
  if (malformed) return reject(422, malformed, 'api_key_malformed');

  const keys = keysFor(projectId);
  if (keys.some((stored) => stored.secret === key)) {
    return reject(409, 'This project already uses that key.', 'api_key_duplicate');
  }
  if (keys.length >= PROJECT_API_KEY_LIMIT) {
    return reject(
      409,
      `A project uses at most ${PROJECT_API_KEY_LIMIT} keys. Remove one to add another.`,
      'api_key_limit',
    );
  }

  const lowered = key.toLowerCase();
  // The probe the live POST makes: a key the provider does not accept is a 502.
  if (lowered.includes(REJECTED_KEY_MARKER) || !looksGoogle(key)) {
    return reject(502, 'The provider rejected this key.', 'api_key_rejected');
  }

  const spent = lowered.includes(SPENT_KEY_MARKER);
  const now = new Date().toISOString();
  keys.push({
    id: nextId++,
    provider: 'gemini',
    state: spent ? 'exhausted' : 'active',
    key_hint: hint(key),
    added_at: now,
    quota: {
      limit: PREVIEW_QUOTA_LIMIT,
      remaining: spent ? 0 : 1840,
      checked_at: now,
    },
    secret: key,
  });
  return respond(collection(projectId), 420);
}

export function mockRemoveProjectApiKey(projectId: number, keyId: number): Promise<void> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  const keys = keysFor(projectId);
  const index = keys.findIndex((key) => key.id === keyId);
  if (index === -1) return reject(404, 'That key has already been removed.');
  keys.splice(index, 1);
  return respond(undefined, 260);
}

/**
 * Stands in for `POST /api/ai-keys/validate`: the provider's verdict on one key,
 * nothing stored. A key the provider refuses is a `200` whose body says so, because
 * that is a fact about the key and not a failed request.
 */
export function mockValidateApiKey(
  apiKey: string,
  provider = 'gemini',
): Promise<ApiKeyValidateResponse> {
  const key = apiKey.trim();
  const malformed = unsendable(key);
  if (malformed) return reject(422, malformed, 'api_key_malformed');
  if (provider !== 'gemini') {
    return reject(422, `Unsupported provider '${provider}'.`, 'provider_unsupported');
  }

  const lowered = key.toLowerCase();
  const refused = lowered.includes(REJECTED_KEY_MARKER) || !looksGoogle(key);
  const spent = lowered.includes(SPENT_KEY_MARKER);
  return respond(
    {
      valid: !refused,
      state: refused ? 'invalid' : spent ? 'exhausted' : 'active',
      provider: 'gemini',
      key_hint: hint(key),
      detail: refused
        ? 'Google did not accept this key. Check it in Google AI Studio and paste it again.'
        : spent
          ? 'This key works but has no quota left right now.'
          : 'This key works.',
      code: refused ? 'api_key_rejected' : null,
    },
    360,
  );
}
