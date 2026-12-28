import axios from 'axios';
import type { ProjectApiKeys } from '@/types';
import { apiRoot as API_URL, sessionConfig } from './client';
import {
  toProjectApiKeys,
  type ApiKeyValidateResponse,
  type ProjectApiKeyRequest,
  type ProjectApiKeysResponse,
} from './dto/projectApiKey.dto';
import {
  mockAddProjectApiKey,
  mockListProjectApiKeys,
  mockRemoveProjectApiKey,
  mockValidateApiKey,
} from './projectApiKey.mock';
import { settingsError } from './projectSettings';

export type * from './dto/projectApiKey.dto';

/**
 * Enable only on a backend that implements
 * prepared_docs/api-contract/project-api-key-contract.md. While this is off the card
 * runs against the in-memory preview beside this module.
 */
export function projectApiKeyEnabled(): boolean {
  return import.meta.env.VITE_PROJECT_API_KEY_API === 'true';
}

/**
 * Enable only on a backend that implements the key check in
 * prepared_docs/api-contract/project-api-key-contract.md. The check is a separate flag
 * from the keys card because it is a separate, project-independent route: a server can
 * answer it before it stores keys at all.
 */
export function aiKeyValidateEnabled(): boolean {
  return projectApiKeyEnabled() || import.meta.env.VITE_AI_KEY_VALIDATE_API === 'true';
}

/**
 * Asks the server whether this key works. Only the provider can tell — Google AI Studio
 * issues both `AIza` keys and newer `AQ.` auth keys, so the key's shape says nothing,
 * and the browser may not call Google itself. A rejected key resolves (with
 * `valid: false`); only a request the server cannot answer rejects.
 */
export async function validateApiKey(userId: number, apiKey: string): Promise<ApiKeyValidateResponse> {
  const body: ProjectApiKeyRequest = { api_key: apiKey.trim() };
  if (!aiKeyValidateEnabled()) {
    return mockValidateApiKey(body.api_key);
  }
  const { data } = await axios.post<ApiKeyValidateResponse>(
    `${API_URL}/ai-keys/validate`,
    body,
    { ...sessionConfig(), params: { user_id: userId } },
  );
  if (typeof data?.valid !== 'boolean' || typeof data.detail !== 'string' || !data.detail.trim()) {
    throw new Error('Invalid AI key validation response.');
  }
  return { valid: data.valid, detail: data.detail };
}

/** The sentence to show when the check itself could not be made. */
export function validateKeyError(error: unknown): string {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  const fallbacks: Record<number, string> = {
    401: 'Your session has expired. Sign in again to add a key.',
    422: 'That key cannot be sent as pasted. Copy it again from aistudio.google.com/apikey.',
    502: 'Google could not check this key right now. Try again in a moment.',
    503: 'Could not reach Google to check this key. Try again in a moment.',
  };
  return settingsError(
    error,
    (status && fallbacks[status]) || 'Could not check this key. Try again.',
  );
}

/** The project's keys, oldest first. Never carries a key itself. Managers only. */
export async function listProjectApiKeys(userId: number, projectId: number): Promise<ProjectApiKeys> {
  if (!projectApiKeyEnabled()) {
    return toProjectApiKeys(await mockListProjectApiKeys(projectId));
  }
  const { data } = await axios.get<ProjectApiKeysResponse>(
    `${API_URL}/${userId}/projects/${projectId}/ai-keys`,
    sessionConfig(),
  );
  return toProjectApiKeys(data);
}

export function listKeysError(error: unknown): string {
  return settingsError(error, 'Could not load this project’s AI keys.');
}

/**
 * Adds one key and returns the updated collection, with the new key last.
 */
export async function addProjectApiKey(userId: number, projectId: number, apiKey: string): Promise<ProjectApiKeys> {
  const body: ProjectApiKeyRequest = { api_key: apiKey.trim() };
  if (!projectApiKeyEnabled()) {
    return toProjectApiKeys(await mockAddProjectApiKey(projectId, body.api_key));
  }
  const { data } = await axios.post<ProjectApiKeysResponse>(
    `${API_URL}/${userId}/projects/${projectId}/ai-keys`,
    body,
    sessionConfig(),
  );
  return toProjectApiKeys(data);
}

/**
 * Removes one stored key. Removing the last one sends the project's AI limits back to
 * their defaults, so the caller must refetch the project settings afterwards.
 */
export async function removeProjectApiKey(userId: number, projectId: number, keyId: number): Promise<void> {
  if (!projectApiKeyEnabled()) {
    await mockRemoveProjectApiKey(projectId, keyId);
    return;
  }
  await axios.delete(`${API_URL}/${userId}/projects/${projectId}/ai-keys/${keyId}`, sessionConfig());
}

/**
 * The sentence to show when adding a key fails. The server's own `detail` wins; these
 * fallbacks cover a response that carries none, per status in the contract.
 */
export function addKeyError(error: unknown): string {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  const fallbacks: Record<number, string> = {
    401: 'Your session has expired. Sign in again to add a key.',
    403: 'You no longer manage this project, so you cannot change its keys.',
    404: 'This project no longer exists.',
    409: 'This key could not be added. Check the project’s key list and limit.',
    422: 'That key cannot be sent as pasted. Copy it again from aistudio.google.com/apikey.',
    502: 'The provider rejected this key. Check it in your provider console and paste it again.',
    503: 'The provider could not be reached to check this key. Try again in a moment.',
  };
  return settingsError(
    error,
    (status && fallbacks[status]) || 'Could not add this key. Try again.',
  );
}

/** The sentence to show when removing a key fails. */
export function removeKeyError(error: unknown): string {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  const fallbacks: Record<number, string> = {
    401: 'Your session has expired. Sign in again to remove this key.',
    403: 'You no longer manage this project, so you cannot change its keys.',
    404: 'That key has already been removed.',
    503: 'The server could not reach the database. Try again in a moment.',
  };
  return settingsError(
    error,
    (status && fallbacks[status]) || 'Could not remove this key. Try again.',
  );
}
