import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { createQueryClient } from '@/app/queryClient';
import { resetProjectApiKeyMock } from '@/services/api/projectApiKey.mock';
import { ApiKeySection } from './ApiKeySection';

function renderKeyCard(projectId = 1) {
  return render(
    <AppProviders queryClient={createQueryClient()}>
      <Tooltip.Provider>
        <ApiKeySection projectId={projectId} />
      </Tooltip.Provider>
    </AppProviders>,
  );
}

const card = () => within(screen.getByRole('region', { name: 'Your own AI keys' }));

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
 * add several keys in a row. The label reads "Provider key" until the first key lands.
 */
async function addKey(user: ReturnType<typeof userEvent.setup>, value: string) {
  await user.type(await card().findByLabelText(/^(Provider key|Add another key)$/), value);
  await user.click(await card().findByRole('button', { name: /Add key/ }));
  await card().findByRole('button', { name: /Add key/ });
}

describe('your own AI keys', () => {
  it('shows nothing but the field until a key is added', async () => {
    renderKeyCard();
    expect(await card().findByLabelText('Provider key')).toHaveValue('');
    expect(card().getByRole('button', { name: /Add key/ })).toBeEnabled();
    expect(card().queryByRole('listitem')).not.toBeInTheDocument();
    expect(card().queryByText(/shared quota/)).not.toBeInTheDocument();
  });

  it('keeps several keys in the order they were added, each with its own quota', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('', '7fQ2'));
    expect(await card().findByText('AIza…7fQ2')).toBeInTheDocument();

    await addKey(user, studioKey('', 'k90P'));
    const rows = await card().findAllByRole('listitem');

    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('AIza…7fQ2')).toBeInTheDocument();
    expect(within(rows[1]).getByText('AIza…k90P')).toBeInTheDocument();
    rows.forEach((row) => {
      expect(within(row).getByText('In use')).toBeInTheDocument();
      expect(within(row).getByText('1,840 of 4,000 requests left')).toBeInTheDocument();
    });
    expect(card().getByText('2 of 10')).toBeInTheDocument();
  });

  it('puts the add field above the keys it adds to', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('', '7fQ2'));
    const field = await card().findByLabelText('Add another key');
    const row = await card().findByRole('listitem');

    expect(field.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('marks a spent key without reporting the limits reset while another key works', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('', 'Wrk1'));
    await addKey(user, studioKey('spent', 'Sp01'));
    const rows = await card().findAllByRole('listitem');

    expect(within(rows[1]).getByText('Out of quota')).toBeInTheDocument();
    expect(within(rows[1]).getByText('No requests left of 4,000')).toBeInTheDocument();
    expect(card().queryByText(/went back to 1 hour/)).not.toBeInTheDocument();
  });

  it('reports the limits reset once every key is spent', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await addKey(user, studioKey('spent', 'Sp01'));

    expect(
      await card().findByText(/went back to 1 hour, and a run is capped at 200 messages/),
    ).toBeInTheDocument();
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
    expect(card().getByText('In use')).toBeInTheDocument();
  });

  it('lets the server, not the client, refuse a key from another provider', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    const foreign = `sk-proj-${'0'.repeat(40)}`;
    await user.type(await card().findByLabelText('Provider key'), foreign);
    // Shaped unlike anything Google issues, so the card says so — without refusing.
    expect(card().getByText(/does not look like a Google AI Studio key/)).toBeInTheDocument();

    await user.click(card().getByRole('button', { name: /Add key/ }));

    expect(await card().findByRole('alert')).toHaveTextContent('Google did not accept this key.');
    expect(card().queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('refuses a key too short to be whole before sending it', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await user.type(await card().findByLabelText('Provider key'), 'AIzaTooShort');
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
      await card().findByLabelText('Provider key'),
      `GEMINI_API_KEY="${studioKey('', '7fQ2')}"`,
    );
    await user.click(card().getByRole('button', { name: /Add key/ }));

    expect(await card().findByText('AIza…7fQ2')).toBeInTheDocument();
  });

  it('asks for a key instead of sending an empty field', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await card().findByLabelText('Provider key');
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
    expect(card().getByLabelText('Add another key')).toBeDisabled();
  });
});

/**
 * The UI prototype is an offline HTML file, so nobody can paste a real Gemini key into
 * it; `VITE_PROJECT_API_KEY_SEED` fills the card instead. These guard the seed itself,
 * because a prototype that opens on a broken card is worse than an empty one.
 */
describe('the seeded key card the UI prototype opens with', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PROJECT_API_KEY_SEED', 'true');
    resetProjectApiKeyMock();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetProjectApiKeyMock();
  });

  it('shows one row of every state the card can draw', async () => {
    renderKeyCard();
    const rows = await card().findAllByRole('listitem');

    expect(rows).toHaveLength(4);
    expect(within(rows[0]).getByText('In use')).toBeInTheDocument();
    expect(within(rows[0]).getByText('1,840 of 4,000 requests left')).toBeInTheDocument();
    // Nearly spent, so the quota bar is visibly part-full rather than full or empty.
    expect(within(rows[1]).getByText('120 of 4,000 requests left')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Out of quota')).toBeInTheDocument();
    expect(within(rows[2]).getByText('No requests left of 4,000')).toBeInTheDocument();
    expect(within(rows[3]).getByText('Rejected')).toBeInTheDocument();
    expect(card().getByText('4 of 10')).toBeInTheDocument();
  });

  it('carries both shapes Google AI Studio issues, the AQ. key included', async () => {
    renderKeyCard();

    expect(await card().findByText('AIza…7fQ2')).toBeInTheDocument();
    expect(card().getByText('AQ.A…Lw8c')).toBeInTheDocument();
  });

  it('keeps the limits unlocked while a seeded key still has quota', async () => {
    renderKeyCard();
    await card().findAllByRole('listitem');

    expect(card().queryByText(/went back to 1 hour/)).not.toBeInTheDocument();
  });

  it('reports the limits reset once the keys with quota are removed', async () => {
    const user = userEvent.setup();
    renderKeyCard();
    await user.click(await card().findByRole('button', { name: 'Remove key AIza…7fQ2' }));
    await waitFor(() => expect(card().getAllByRole('listitem')).toHaveLength(3));
    await user.click(await card().findByRole('button', { name: 'Remove key AQ.A…Lw8c' }));

    expect(
      await card().findByText(/went back to 1 hour, and a run is capped at 200 messages/),
    ).toBeInTheDocument();
  });

  it('gives each project its own copy, so one demo does not disturb the next', async () => {
    const first = renderKeyCard(1);
    expect(await card().findByText('AIza…7fQ2')).toBeInTheDocument();
    first.unmount();

    renderKeyCard(2);
    const rows = await card().findAllByRole('listitem');
    expect(rows).toHaveLength(4);
  });
});
