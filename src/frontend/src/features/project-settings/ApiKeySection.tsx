import { useState, type CSSProperties, type FormEvent } from 'react';
import { Button, Icon, PasswordInput } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { addKeyError, removeKeyError, validateKeyError } from '@/services/api/projectApiKey';
import type { ProjectApiKey, ProjectApiKeys } from '@/types';
import { SettingCard } from './SettingCard';
import {
  API_KEY_MAX,
  MAX_MESSAGES_PER_LLM_RUN,
  MIN_LLM_COOLDOWN_MINUTES,
  PROJECT_API_KEY_MAX,
  addKeyBlocked,
  apiKeyNotice,
  apiKeyProblem,
  apiKeyStatus,
  normalizeApiKey,
  formatDuration,
  formatQuota,
  keysFallbackNotice,
  quotaFill,
} from './logic';
import {
  useAddProjectApiKey,
  useProjectApiKeys,
  useRemoveProjectApiKey,
  useValidateApiKey,
} from './useProjectSettings';

const HELP = [
  'UniFlow runs every project on its shared AI quota. Add your own provider keys and this project uses yours instead.',
  `Keys are tried in the order you added them. When one runs out, the next takes over, and UniFlow's shared quota is the last resort. Add up to ${PROJECT_API_KEY_MAX}.`,
  `While any key has quota, the AI limits above can go below ${formatDuration(MIN_LLM_COOLDOWN_MINUTES)} and above ${MAX_MESSAGES_PER_LLM_RUN} messages.`,
  'Keys are stored for this project only and are never shown again. Remove one any time.',
];

/**
 * Bring your own LLM keys: several provider keys per project, each showing the quota it
 * has left. See prepared_docs/api-contract/project-api-key-contract.md.
 */
export function ApiKeySection({ projectId }: { projectId: number }) {
  const { data, isPending, isError } = useProjectApiKeys(projectId);

  return (
    <SettingCard
      title="Your own AI keys"
      help={HELP}
      aside={
        data && data.keys.length > 0 ? (
          <span className="setting-count">
            {data.keys.length} of {PROJECT_API_KEY_MAX}
          </span>
        ) : undefined
      }
    >
      {isPending ? (
        <p role="status" className="setting-hint">
          Loading keys…
        </p>
      ) : isError || !data ? (
        <p className="setting-error" role="alert">
          Could not read this project’s keys. Reload the page to try again.
        </p>
      ) : (
        <ApiKeyList projectId={projectId} collection={data} />
      )}
    </SettingCard>
  );
}

function ApiKeyList({ projectId, collection }: { projectId: number; collection: ProjectApiKeys }) {
  const add = useAddProjectApiKey(projectId);
  const check = useValidateApiKey();
  const remove = useRemoveProjectApiKey(projectId);
  const showToast = useToast();
  const [typed, setTyped] = useState('');
  const [touched, setTouched] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);

  const problem = apiKeyProblem(typed);
  // Not a refusal: the shapes Google issues change, so an unfamiliar one is only noted.
  const notice = apiKeyNotice(typed);
  const fallback = keysFallbackNotice(collection);
  const full = addKeyBlocked(collection);
  const busy = add.isPending || check.isPending || remove.isPending;
  // A provider key is long. Show the rule only once the person has tried to send it.
  const fieldError = touched && problem ? problem : undefined;

  const store = (key: string) => {
    add.mutate(key, {
      onSuccess: (next) => {
        setTyped('');
        setTouched(false);
        setFailure(null);
        const added = next.keys.at(-1);
        showToast(
          added?.state === 'exhausted' ? 'Key added. It has no quota left yet.' : 'Key added.',
          added?.state === 'exhausted' ? 'warn' : 'success',
        );
      },
      onError: (error) => setFailure(addKeyError(error)),
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched(true);
    if (problem || full || busy) return;
    // Send the key itself, not the .env line or quotes it may have been copied inside.
    const key = normalizeApiKey(typed);
    // Whether this is a working Google AI Studio key is Google's to say, so ask the
    // server first; it keeps nothing. Only then is the key stored.
    check.mutate(key, {
      onSuccess: (verdict) => {
        if (!verdict.valid) {
          setFailure(verdict.detail);
          return;
        }
        store(key);
      },
      onError: (error) => setFailure(validateKeyError(error)),
    });
  };

  const onRemove = (key: ProjectApiKey) => {
    if (busy) return;
    setRemovingId(key.id);
    remove.mutate(key.id, {
      onSuccess: () => {
        setFailure(null);
        showToast(`Key ${key.keyHint} removed.`, 'success');
      },
      onError: (error) => setFailure(removeKeyError(error)),
      onSettled: () => setRemovingId(null),
    });
  };

  return (
    <div className="api-key">
      <form className="api-key-form" onSubmit={submit} noValidate>
        <div className="project-settings-field">
          <label className="setting-label" htmlFor="project-api-key">
            {collection.keys.length ? 'Add another key' : 'Provider key'}
          </label>
          <div className="api-key-row">
            <PasswordInput
              id="project-api-key"
              className="api-key-input"
              value={typed}
              placeholder="AIzaSy…"
              autoComplete="off"
              spellCheck={false}
              maxLength={API_KEY_MAX}
              disabled={busy || Boolean(full)}
              aria-invalid={Boolean(fieldError) || undefined}
              aria-describedby={fieldError ? 'project-api-key-error' : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
                setFailure(null);
              }}
            />
            <Button
              type="submit"
              variant="primary"
              icon={busy ? 'loader' : 'key'}
              spinning={check.isPending || add.isPending}
              disabled={busy || Boolean(full)}
            >
              {check.isPending ? 'Checking with Google…' : add.isPending ? 'Adding…' : 'Add key'}
            </Button>
          </div>
          {fieldError && (
            <p id="project-api-key-error" className="setting-error" role="alert">
              {fieldError}
            </p>
          )}
          {!fieldError && notice && <p className="setting-hint">{notice}</p>}
          {full && <p className="setting-hint">{full}</p>}
        </div>
      </form>

      {failure && (
        <p className="setting-error" role="alert">
          {failure}
        </p>
      )}

      {collection.keys.length > 0 && (
        <ul className="api-key-list">
          {collection.keys.map((key) => (
            <ApiKeyRow
              key={key.id}
              apiKey={key}
              disabled={busy}
              removing={removingId === key.id}
              onRemove={() => onRemove(key)}
            />
          ))}
        </ul>
      )}

      {/* The conclusion the rows above lead to, so it follows them. */}
      {fallback && (
        <p className="api-key-fallback" role="status">
          <Icon name="alertTriangle" size={13} aria-hidden="true" />
          {fallback}
        </p>
      )}
    </div>
  );
}

/** One stored key: what it is, what state it is in, and how much quota it has left. */
function ApiKeyRow({
  apiKey,
  disabled,
  removing,
  onRemove,
}: {
  apiKey: ProjectApiKey;
  disabled: boolean;
  removing: boolean;
  onRemove: () => void;
}) {
  const status = apiKeyStatus(apiKey);
  const quota = formatQuota(apiKey.quota);

  return (
    <li className="api-key-item" data-tone={status.tone}>
      <code className="api-key-hint">{apiKey.keyHint}</code>
      <p className="api-key-state">{status.headline}</p>
      <Button
        variant="ghost"
        icon={removing ? 'loader' : 'trash'}
        spinning={removing}
        disabled={disabled}
        className="api-key-remove"
        aria-label={`Remove key ${apiKey.keyHint}`}
        onClick={onRemove}
      >
        {removing ? 'Removing…' : 'Remove'}
      </Button>
      {quota && (
        <div className="api-key-quota">
          <div
            className="api-key-quota-bar"
            style={{ '--fill': quotaFill(apiKey.quota) } as CSSProperties}
            aria-hidden="true"
          />
          <p className="api-key-quota-text">{quota}</p>
        </div>
      )}
    </li>
  );
}
