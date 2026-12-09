// Wire shapes for prepared_docs/api-contract/project-api-key-contract.md.
import type { ProjectApiKeys } from '@/types';

export interface ProjectApiKeyResponse {
  id: number;
  key_hint: string;
}

export interface ProjectApiKeysResponse {
  limits_unlocked: boolean;
  keys: ProjectApiKeyResponse[];
}

export interface ProjectApiKeyRequest {
  api_key: string;
}

export interface ApiKeyValidateResponse {
  valid: boolean;
  detail: string;
}

export function toProjectApiKeys(res: ProjectApiKeysResponse): ProjectApiKeys {
  const keys = res.keys.map((key) => ({ id: key.id, keyHint: key.key_hint }));
  return {
    keys,
    limitsUnlocked: res.limits_unlocked === true && keys.length > 0,
  };
}
