import { useState, type FormEvent } from 'react';
import { Button, Icon, PasswordInput } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import {
  addKeyError,
  listKeysError,
  removeKeyError,
  validateKeyError,
} from '@/services/api/projectApiKey';
import type { ProjectApiKey, ProjectApiKeys } from '@/types';
import { SettingCard } from './SettingCard';
import {
  API_KEY_MAX,
  PROJECT_API_KEY_MAX,
  addKeyBlocked,
  apiKeyNotice,
  apiKeyProblem,
  normalizeApiKey,
} from './logic';
import {
  useAddProjectApiKey,
  useProjectApiKeys,
  useRemoveProjectApiKey,
  useValidateApiKey,
} from './useProjectSettings';
import { useSession } from "@/hooks/useSession";
const HELP = [
  'Project keys are tried in the order you add them. UniFlow’s shared AI is the fallback.',
  'Keys belong to this project. Only a masked version is shown after you add one.',
];

export function ApiKeySection({ projectId }: { projectId: number }) {
  const { session } = useSession();
  const userId = session?.member.id ?? 0;
  if (!userId) {
    throw new Error('User ID is not available in session');
  }
  const { data, isPending, isError, error, refetch, isFetching } = useProjectApiKeys(userId, projectId);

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
        <div className="settings-failure">
          <p className="setting-error" role="alert">
            {listKeysError(error)}
          </p>
          <Button disabled={isFetching} onClick={() => void refetch()}>
            {isFetching ? 'Retrying…' : 'Try again'}
          </Button>
        </div>
      ) : (
        <ApiKeyList userId={userId} projectId={projectId} collection={data} />
      )}
    </SettingCard>
  );
}

function ApiKeyList({ userId, projectId, collection }: { userId: number, projectId: number; collection: ProjectApiKeys }) {
  const add = useAddProjectApiKey(userId, projectId);
  const check = useValidateApiKey(userId);
  const remove = useRemoveProjectApiKey(userId, projectId);
  const showToast = useToast();
  const [typed, setTyped] = useState('');
  const [touched, setTouched] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);

  const problem = apiKeyProblem(typed);
  // Not a refusal: the shapes Google issues change, so an unfamiliar one is only noted.
  const notice = apiKeyNotice(typed);
  const full = addKeyBlocked(collection);
  const busy = add.isPending || check.isPending || remove.isPending;
  // A provider key is long. Show the rule only once the person has tried to send it.
  const fieldError = touched && problem ? problem : undefined;

  const store = (key: string) => {
    add.mutate(key, {
      onSuccess: () => {
        setTyped('');
        setTouched(false);
        setFailure(null);
        showToast('Key added.', 'success');
      },
      onError: (error) => setFailure(addKeyError(error)),
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched(true);
    if (problem || full || busy) return;
    setFailure(null);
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

  const hasKeys = collection.keys.length > 0;
  const usesProjectKeys = collection.limitsUnlocked;

  return (
    <div className="api-key">
      <div
        className="api-key-source"
        data-source={usesProjectKeys ? 'project' : 'shared'}
        role="status"
      >
        <span className="api-key-source-icon">
          <Icon name={usesProjectKeys ? 'key' : 'server'} size={18} />
        </span>
        <div>
          <p className="api-key-source-title">
            {usesProjectKeys ? 'Project keys first' : 'Using UniFlow’s shared AI'}
          </p>
          <p className="api-key-source-detail">
            {usesProjectKeys
              ? 'UniFlow takes over when the project’s keys cannot complete a request.'
              : hasKeys
                ? 'Project keys are currently unavailable. Shared AI limits apply.'
                : 'Add a Gemini key to let this project use its own AI access.'}
          </p>
        </div>
      </div>
      <form onSubmit={submit} noValidate>
        <div className="project-settings-field">
          <label className="setting-label" htmlFor="project-api-key">
            Gemini API key
          </label>
          <div className="api-key-row">
            <PasswordInput
              id="project-api-key"
              className="api-key-input"
              value={typed}
              placeholder="Paste a key from Google AI Studio"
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
              icon={check.isPending || add.isPending ? 'loader' : 'plus'}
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

      {hasKeys && (
        <div className="api-key-order">
          <h3 id="project-key-order" className="setting-label">
            Key order
          </h3>
          <ol className="api-key-list" aria-labelledby="project-key-order" role="list">
            {collection.keys.map((key, index) => (
              <li key={key.id} className="api-key-item">
                <span className="api-key-position" aria-hidden="true">
                  {index + 1}
                </span>
                <code className="api-key-hint">{key.keyHint}</code>
                <Button
                  variant="ghost"
                  icon={removingId === key.id ? 'loader' : 'trash'}
                  spinning={removingId === key.id}
                  disabled={busy}
                  className="api-key-remove"
                  aria-label={`Remove key ${key.keyHint}`}
                  onClick={() => onRemove(key)}
                >
                  {removingId === key.id ? 'Removing…' : 'Remove'}
                </Button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
