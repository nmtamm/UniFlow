import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as Tooltip from '@radix-ui/react-tooltip';
import axios, { type AxiosAdapter } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { createQueryClient } from '@/app/queryClient';
import { resetProjectApiKeyMock } from '@/services/api/projectApiKey.mock';
import { apiRoot } from '@/services/api/client';
import { useSessionStore } from '@/stores/sessionStore';
import { ApiKeySection } from './ApiKeySection';

function renderKeyCard(projectId = 1) {
  if (!useSessionStore.getState().session) {
    useSessionStore.getState().setSession({
      role: 'manager',
      member: { id: 7, name: 'manager', fullName: 'Test Manager', initials: 'TM', avatarColor: '' },
      token: 'test-token',
    });
  }
  return render(
    <AppProviders queryClient={createQueryClient()}>
      <Tooltip.Provider>
        <ApiKeySection projectId={projectId} />
      </Tooltip.Provider>
    </AppProviders>,
  );
}

const card = () => within(screen.getByRole('region', { name: 'Your own AI keys' }));

/** The status shown beside each owner of the keys, whichever one is in use. */
const owners = () => ({
  project: card().getByText('Your project’s keys').nextElementSibling?.textContent,
  uniflow: card().getByText('UniFlow’s shared keys').nextElementSibling?.textContent,
});

/**
 * A key shaped the way Google AI Studio issues them: `AIza` and 35 more characters.
 * `body` carries a preview marker, `tail` the four characters the hint shows.
 */
const studioKey = (body = '', tail = 'ZzZz') =>
  `AIza${body}${'Q'.repeat(35 - body.length - tail.length)}${tail}`;

/** The other shape Google AI Studio issues: the `AQ.` auth key, of no fixed width. */
const authKey = (tail = 'ZzZz') => `AQ.Ab8RN6${'Q'.repeat(50)}${tail}`;

/**
 * Pastes one key into the add field and waits for the probe to settle, so a test can
 * add several keys in a row.
 */
async function addKey(user: ReturnType<typeof userEvent.setup>, value: string) {
  await user.type(await card().findByLabelText('Gemini API key'), value);
  await user.click(await card().findByRole('button', { name: /Add key/ }));
  await card().findByRole('button', { name: /Add key/ });
}

describe('your own AI keys', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PROJECT_API_KEY_API', 'false');
  });

  it('shows shared AI and an add field for a project with no keys', async () => {
    renderKeyCard();
    expect(await card().findByLabelText('Gemini API key')).toHaveValue('');
    expect(card().getByRole('button', { name: /Add key/ })).toBeEnabled();
    expect(card().queryByRole('listitem')).not.toBeInTheDocument();
    expect(card().getByRole('status')).toHaveTextContent('Using UniFlow’s shared keys');
    expect(owners()).toEqual({ project: 'None added', uniflow: 'In use' });
  });

  it('keeps keys in the order they will be tried without showing remaining requests', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('', '7fQ2'));
    expect(await card().findByText('AIza…7fQ2')).toBeInTheDocument();

    await addKey(user, studioKey('', 'k90P'));
    const rows = await card().findAllByRole('listitem');

    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('AIza…7fQ2')).toBeInTheDocument();
    expect(within(rows[1]).getByText('AIza…k90P')).toBeInTheDocument();
    expect(card().getByRole('list', { name: 'Key order' })).toBeInTheDocument();
    expect(card().queryByText(/requests left/)).not.toBeInTheDocument();
    expect(card().getByText('2 of 10')).toBeInTheDocument();
  });

  it('puts the add field above the keys it adds to', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('', '7fQ2'));
    const field = await card().findByLabelText('Gemini API key');
    const row = await card().findByRole('listitem');

    expect(field.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('continues to prefer project keys while one is available', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('', 'Wrk1'));
    await addKey(user, studioKey('spent', 'Sp01'));
    const rows = await card().findAllByRole('listitem');

    expect(within(rows[1]).getByText('AIza…Sp01')).toBeInTheDocument();
    expect(card().getByRole('status')).toHaveTextContent('Using your project’s keys');
    expect(owners()).toEqual({ project: 'In use', uniflow: 'Backup' });
  });

  it('says UniFlow’s keys are in use when the project’s own key is out of quota', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('spent', 'Sp01'));

    expect(await card().findByText('AIza…Sp01')).toBeInTheDocument();
    const status = card().getByRole('status');
    expect(status).toHaveTextContent('Using UniFlow’s shared keys, not yours');
    expect(status).toHaveTextContent('AI intervals must be at least 30 minutes.');
    expect(owners()).toEqual({ project: 'Not in use', uniflow: 'In use' });
  });

  it('refuses the same key twice', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('', 'Only'));
    await addKey(user, studioKey('', 'Only'));

    expect(await card().findByRole('alert')).toHaveTextContent(
      'This project already uses that key.',
    );
    expect(card().getAllByRole('listitem')).toHaveLength(1);
  });

  it('reports the provider rejecting a key without storing it', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    // The check runs before the key is stored, so this is the check's own sentence.
    await addKey(user, studioKey('nope', 'No01'));

    expect(await card().findByRole('alert')).toHaveTextContent('Google did not accept this key.');
    expect(card().queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('takes the newer AQ. auth key Google AI Studio now issues', async () => {
    // The shape rule this card used to apply refused these, so a key copied straight
    // out of Google could not be added at all.
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, authKey('Aq01'));

    expect(await card().findByText('AQ.A…Aq01')).toBeInTheDocument();
    expect(card().getByRole('status')).toHaveTextContent('Using your project’s keys');
  });

  it('lets the server, not the client, refuse a key from another provider', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    const foreign = `sk-proj-${'0'.repeat(40)}`;
    await user.type(await card().findByLabelText('Gemini API key'), foreign);
    // Shaped unlike anything Google issues, so the card says so — without refusing.
    expect(card().getByText(/does not look like a Google AI Studio key/)).toBeInTheDocument();

    await user.click(card().getByRole('button', { name: /Add key/ }));

    expect(await card().findByRole('alert')).toHaveTextContent('Google did not accept this key.');
    expect(card().queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('refuses a key too short to be whole before sending it', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await user.type(await card().findByLabelText('Gemini API key'), 'AIzaTooShort');
    await user.click(card().getByRole('button', { name: /Add key/ }));

    expect(await card().findByRole('alert')).toHaveTextContent(
      'That is only 12 characters, so part of the key is missing.',
    );
    expect(card().queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('takes a key copied as an env line, quotes and all', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await user.type(
      await card().findByLabelText('Gemini API key'),
      `GEMINI_API_KEY="${studioKey('', '7fQ2')}"`,
    );
    await user.click(card().getByRole('button', { name: /Add key/ }));

    expect(await card().findByText('AIza…7fQ2')).toBeInTheDocument();
  });

  it('asks for a key instead of sending an empty field', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await card().findByLabelText('Gemini API key');
    await user.click(card().getByRole('button', { name: /Add key/ }));

    expect(await card().findByRole('alert')).toHaveTextContent(
      'Paste the key from Google AI Studio.',
    );
  });

  it('removes one key and leaves the rest', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('', '7fQ2'));
    await addKey(user, studioKey('', 'k90P'));
    await user.click(await card().findByRole('button', { name: 'Remove key AIza…7fQ2' }));

    await waitFor(() => expect(card().getAllByRole('listitem')).toHaveLength(1));
    expect(card().getByText('AIza…k90P')).toBeInTheDocument();
    expect(card().queryByText('AIza…7fQ2')).not.toBeInTheDocument();
  });

  it('stops adding at ten keys and says how to make room', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    for (let index = 0; index < 10; index += 1) {
      await addKey(user, studioKey('', `K${String(index).padStart(3, '0')}`));
    }

    expect(await card().findByText('10 of 10')).toBeInTheDocument();
    expect(
      card().getByText('A project uses at most 10 keys. Remove one to add another.'),
    ).toBeInTheDocument();
    expect(card().getByRole('button', { name: /Add key/ })).toBeDisabled();
    expect(card().getByLabelText('Gemini API key')).toBeDisabled();
  }, 30_000);
});

describe('the AI keys card over REST', () => {
  const collectionUrl = `${apiRoot}/7/projects/1/ai-keys`;
  const validateUrl = `${apiRoot}/ai-keys/validate`;
  const empty = { limits_unlocked: false, keys: [] };
  const adapter = axios.defaults.adapter;

  beforeEach(() => {
    vi.stubEnv('VITE_PROJECT_API_KEY_API', 'true');
    vi.stubEnv('VITE_AI_KEY_VALIDATE_API', 'false');
    useSessionStore.getState().setSession({
      role: 'manager',
      member: { id: 7, name: 'manager', fullName: 'Test Manager', initials: 'TM', avatarColor: '' },
      token: 'test-token',
    });
  });

  afterEach(() => {
    axios.defaults.adapter = adapter;
  });

  it('loads, validates, saves, and removes a key through authenticated HTTP requests', async () => {
    const key = authKey('Aq01');
    const stored = { limits_unlocked: true, keys: [{ id: 42, key_hint: 'AQ.A…Aq01' }] };
    const transport = vi.fn<AxiosAdapter>(async (config) => {
      const url = config.url;
      const method = config.method;
      expect(config.headers.get('Authorization')).toBe('Bearer test-token');
      if (method === 'post') expect(JSON.parse(config.data)).toEqual({ api_key: key });
      const response = { config, headers: {}, statusText: '' };
      if (method === 'get' && url === collectionUrl)
        return { ...response, data: empty, status: 200 };
      if (method === 'post' && url === validateUrl) {
        expect(config.params).toEqual({ user_id: 7 });
        return {
          ...response,
          data: { valid: true, detail: 'Google accepted this key.' },
          status: 200,
        };
      }
      if (method === 'post' && url === collectionUrl) {
        return { ...response, data: stored, status: 201 };
      }
      if (method === 'delete' && url === `${collectionUrl}/42`) {
        return { ...response, data: '', status: 204 };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    axios.defaults.adapter = transport;

    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, `GEMINI_API_KEY="${key}"`);
    expect(await card().findByText('Using your project’s keys')).toBeInTheDocument();
    await user.click(card().getByRole('button', { name: 'Remove key AQ.A…Aq01' }));
    expect(await card().findByText('Using UniFlow’s shared keys')).toBeInTheDocument();
    expect(transport.mock.calls.map(([config]) => [config.method, config.url])).toEqual([
      ['get', collectionUrl],
      ['post', validateUrl],
      ['post', collectionUrl],
      ['delete', `${collectionUrl}/42`],
      ['get', collectionUrl],
    ]);
  });

  it.each([
    [false, 'Google did not accept this key.'],
    ['false', 'Could not check this key. Try again.'],
  ])('stops before storing a key when validation returns %p', async (valid, message) => {
    const transport = vi.fn<AxiosAdapter>(async (config) => ({
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: config.url === validateUrl ? { valid, detail: message } : empty,
    }));
    axios.defaults.adapter = transport;

    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey());
    expect(await card().findByRole('alert')).toHaveTextContent(message);
    expect(transport.mock.calls.map(([config]) => config.url)).toEqual([
      collectionUrl,
      validateUrl,
    ]);
  });
});

/**
 * The UI prototype is an offline HTML file, so nobody can paste a real Gemini key into
 * it; `VITE_PROJECT_API_KEY_SEED` fills the card instead. These guard the seed itself,
 * because a prototype that opens on a broken card is worse than an empty one.
 */
describe('the seeded key card the UI prototype opens with', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PROJECT_API_KEY_API', 'false');
    vi.stubEnv('VITE_PROJECT_API_KEY_SEED', 'true');
    resetProjectApiKeyMock();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetProjectApiKeyMock();
  });

  it('shows both masked key formats in fallback order', async () => {
    renderKeyCard();
    const rows = await card().findAllByRole('listitem');

    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('AIza…7fQ2')).toBeInTheDocument();
    expect(within(rows[1]).getByText('AQ.A…Lw8c')).toBeInTheDocument();
    expect(card().getByText('2 of 10')).toBeInTheDocument();
  });

  it('keeps the limits unlocked while a seeded key still has quota', async () => {
    renderKeyCard();
    await card().findAllByRole('listitem');

    expect(card().getByRole('status')).toHaveTextContent('Using your project’s keys');
  });

  it('shows shared AI after the last key is removed', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await user.click(await card().findByRole('button', { name: 'Remove key AIza…7fQ2' }));
    await waitFor(() => expect(card().getAllByRole('listitem')).toHaveLength(1));
    await user.click(await card().findByRole('button', { name: 'Remove key AQ.A…Lw8c' }));

    expect(await card().findByText('Using UniFlow’s shared keys')).toBeInTheDocument();
  });

  it('gives each project its own copy, so one demo does not disturb the next', async () => {
    const first = renderKeyCard(1);
    expect(await card().findByText('AIza…7fQ2')).toBeInTheDocument();
    first.unmount();

    renderKeyCard(2);
    const rows = await card().findAllByRole('listitem');
    expect(rows).toHaveLength(2);
  });
});
