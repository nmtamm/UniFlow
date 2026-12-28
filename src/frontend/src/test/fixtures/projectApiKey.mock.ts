// Preview for the Your own AI keys card, answering the shapes in
// prepared_docs/api-contract/project-api-key-contract.md.
import { AxiosError, AxiosHeaders } from 'axios';
import { respond } from '@/services/api/client';
import type {
  ApiKeyValidateResponse,
  ProjectApiKeyResponse,
  ProjectApiKeysResponse,
} from '@/services/api/dto/projectApiKey.dto';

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

interface MockKey extends ProjectApiKeyResponse {
  secret: string;
  available: boolean;
  seeded?: boolean;
}

const states = new Map<number, MockKey[]>();
const previewReads = new Map<number, number>();
let nextId = 1;

let seedEnabled = false;
function seeded(): boolean {
  return seedEnabled;
}

function seedKeys(): MockKey[] {
  return ['AIzaSyB0dPreviewPreviewPreviewPrev7fQ2', `AQ.Ab8RN6Preview${'x'.repeat(40)}Lw8c`].map(
    (secret) => ({
      id: nextId++,
      key_hint: hint(secret),
      secret,
      available: true,
      seeded: true,
    }),
  );
}

export function resetProjectApiKeyMock(seed = false) {
  seedEnabled = seed;
  states.clear();
  previewReads.clear();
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

function keysFor(projectId: number): MockKey[] {
  let keys = states.get(projectId);
  if (!keys) {
    keys = seeded() ? seedKeys() : [];
    states.set(projectId, keys);
  }
  return keys;
}

function collection(projectId: number): ProjectApiKeysResponse {
  return {
    limits_unlocked: previewLimitsUnlocked(projectId),
    keys: keysFor(projectId).map(({ id, key_hint }) => ({ id, key_hint })),
  };
}

export function previewLimitsUnlocked(projectId: number): boolean {
  return keysFor(projectId).some((key) => key.available);
}

export function mockListProjectApiKeys(projectId: number): Promise<ProjectApiKeysResponse> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  if (seeded()) {
    // Demo the switch to shared limits on the fourth read for the seeded keys.
    const reads = (previewReads.get(projectId) ?? 0) + 1;
    previewReads.set(projectId, reads);
    if (reads === 4) {
      keysFor(projectId).forEach((key) => {
        if (key.seeded) key.available = false;
      });
    }
  }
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

  keys.push({
    id: nextId++,
    key_hint: hint(key),
    secret: key,
    available: !lowered.includes(SPENT_KEY_MARKER),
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
export function mockValidateApiKey(apiKey: string): Promise<ApiKeyValidateResponse> {
  const key = apiKey.trim();
  const malformed = unsendable(key);
  if (malformed) return reject(422, malformed, 'api_key_malformed');

  const valid = looksGoogle(key) && !key.toLowerCase().includes(REJECTED_KEY_MARKER);
  return respond(
    {
      valid,
      detail: valid
        ? 'Google accepted this key.'
        : 'Google did not accept this key. Check it in Google AI Studio and paste it again.',
    },
    360,
  );
}
