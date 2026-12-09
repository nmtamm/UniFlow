/**
 * A project's own AI provider keys, as the settings screen reads them.
 * Mirrors prepared_docs/api-contract/project-api-key-contract.md.
 * A key itself never reaches the client; only its `keyHint` does.
 */

/**
 * `active` — the key works and has quota left.
 * `exhausted` — valid but out of quota, so the backend skips it for now.
 * `invalid` — the provider rejected the key, so the backend no longer tries it.
 */
export type ProjectApiKeyState = 'active' | 'exhausted' | 'invalid';

/** What the provider reports about one key's remaining requests. */
export interface ProjectApiKeyQuota {
  limit: number;
  remaining: number;
  /** ISO-8601 UTC timestamp of the backend's last quota read. */
  checkedAt: string;
}

export interface ProjectApiKey {
  /** `Project_Api_Key.id`, the id a removal takes. */
  id: number;
  provider: string;
  state: ProjectApiKeyState;
  /** First four and last four characters, joined by an ellipsis. */
  keyHint: string;
  /** ISO-8601 UTC timestamp. */
  addedAt: string;
  /** Null when the provider reports no quota. */
  quota: ProjectApiKeyQuota | null;
}

export interface ProjectApiKeys {
  projectId: number;
  /** Oldest first, the order the backend tries them in. Empty means shared quota. */
  keys: ProjectApiKey[];
  /** Whether this project may currently set AI limits below their defaults. */
  limitsUnlocked: boolean;
}
