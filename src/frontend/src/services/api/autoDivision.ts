import axios from 'axios';
import { ApiError, apiRoot as API_URL, sessionConfig } from './client';
import type {
  PendingProposal,
  ProposalVersion,
  PurposeProposal,
  PurposeProposalDraft,
  SprintProposal,
  SprintProposalDraft,
} from './dto/task.dto';

export const sprintProposalEnabled = () => true;
export const purposeProposalEnabled = () => true;

function readPendingProposal<T>(data: PendingProposal<T>): PendingProposal<T> {
  const proposal = data?.proposal;
  if (
    !data ||
    !Number.isSafeInteger(data.remaining_task_count) ||
    data.remaining_task_count < 0 ||
    (proposal !== null &&
      (typeof proposal?.proposal_id !== 'string' ||
        !proposal.proposal_id.trim() ||
        !Number.isSafeInteger(proposal.revision) ||
        proposal.revision < 1))
  ) {
    throw new ApiError('The server did not return valid pending suggestions.');
  }
  return data;
}

function readSprintProposal(data: PendingProposal<SprintProposal>) {
  const pending = readPendingProposal(data);
  const proposal = pending.proposal;
  if (proposal && (!Array.isArray(proposal.sprints) || !Array.isArray(proposal.assignments))) {
    throw new ApiError('The server did not return a sprint proposal.');
  }
  return pending;
}

async function getPendingProposal<T>(projectId: number, type: 'sprint' | 'purpose') {
  try {
    const { data } = await axios.get<PendingProposal<T>>(
      `${API_URL}/projects/${projectId}/${type}-proposals`,
      sessionConfig(),
    );
    return data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 405) {
      throw new ApiError('Pending suggestions are not available on this server.', 405);
    }
    throw error;
  }
}

export async function getSprintProposal(projectId: number) {
  return readSprintProposal(await getPendingProposal<SprintProposal>(projectId, 'sprint'));
}

export async function createSprintProposal(projectId: number, expected: ProposalVersion | null) {
  if (!sprintProposalEnabled())
    throw new ApiError('Automatic sprint assignment is currently unavailable.');
  const { data } = await axios.post<PendingProposal<SprintProposal>>(
    `${API_URL}/projects/${projectId}/sprint-proposals`,
    { expected_proposal: expected },
    sessionConfig(),
  );
  return readSprintProposal(data);
}

export async function saveSprintProposal(
  projectId: number,
  expected: ProposalVersion | null,
  draft: SprintProposalDraft,
) {
  const { data } = await axios.put<PendingProposal<SprintProposal>>(
    `${API_URL}/projects/${projectId}/sprint-proposals`,
    { ...draft, expected_proposal: expected },
    sessionConfig(),
  );
  return readSprintProposal(data);
}

export type ProposalApplyStatus = 'not_persisted' | 'persisted';

async function applyProposal(
  kind: 'sprint' | 'purpose',
  projectId: number,
  proposalId: string,
  revision: number,
): Promise<ProposalApplyStatus> {
  try {
    const { status, data } = await axios.post<{ status: ProposalApplyStatus }>(
      `${API_URL}/projects/${projectId}/${kind}-proposals/${encodeURIComponent(proposalId)}/apply`,
      { expected_revision: revision },
      sessionConfig(),
    );
    if (status === 200 && (data?.status === 'not_persisted' || data?.status === 'persisted')) {
      return data.status;
    }
    throw new ApiError('The server did not confirm the assignments. Check the board before retrying.');
  } catch (error) {
    if (axios.isAxiosError(error) && (error.response?.status ?? 0) >= 500) {
      throw new ApiError(
        'A server error prevented the assignments from being saved. Please try again later.',
        error.response?.status,
      );
    }
    throw error;
  }
}

export async function applySprintProposal(
  projectId: number,
  proposalId: string,
  revision: number,
): Promise<ProposalApplyStatus> {
  if (!sprintProposalEnabled())
    throw new ApiError('Automatic sprint assignment is currently unavailable.');
  return applyProposal('sprint', projectId, proposalId, revision);
}

function readPurposeProposal(response: PendingProposal<PurposeProposal>) {
  const pending = readPendingProposal(response);
  const data = pending.proposal;
  if (!data) return pending;
  const keys = new Set<string>();
  if (
    !Array.isArray(data.purposes) ||
    !data.purposes.every(
      (item) =>
        item &&
        typeof item.purpose_key === 'string' &&
        Boolean(item.purpose_key.trim()) &&
        typeof item.description === 'string' &&
        (item.purpose_id === null || (Number.isInteger(item.purpose_id) && item.purpose_id > 0)),
    ) ||
    !Array.isArray(data.assignments) ||
    !data.assignments.every(
      (item) =>
        item &&
        Number.isInteger(item.task_id) &&
        item.task_id > 0 &&
        (item.purpose_key === null || typeof item.purpose_key === 'string'),
    ) ||
    new Set(data.assignments.map(({ task_id }) => task_id)).size !== data.assignments.length
  ) {
    throw new ApiError('The server did not return a valid purpose proposal.');
  }
  for (const { purpose_key } of data.purposes) keys.add(purpose_key);
  if (
    keys.size !== data.purposes.length ||
    data.assignments.some(({ purpose_key }) => purpose_key !== null && !keys.has(purpose_key))
  ) {
    throw new ApiError('The server did not return a valid purpose proposal.');
  }
  return pending;
}

export async function getPurposeProposal(projectId: number) {
  return readPurposeProposal(await getPendingProposal<PurposeProposal>(projectId, 'purpose'));
}

export async function createPurposeProposal(projectId: number, expected: ProposalVersion | null) {
  if (!purposeProposalEnabled()) throw new ApiError('Automatic purpose assignment is unavailable.');
  const { data } = await axios.post<PendingProposal<PurposeProposal>>(
    `${API_URL}/projects/${projectId}/purpose-proposals`,
    { expected_proposal: expected },
    sessionConfig(),
  );
  return readPurposeProposal(data);
}

export async function savePurposeProposal(
  projectId: number,
  expected: ProposalVersion | null,
  draft: PurposeProposalDraft,
) {
  const { data } = await axios.put<PendingProposal<PurposeProposal>>(
    `${API_URL}/projects/${projectId}/purpose-proposals`,
    { ...draft, expected_proposal: expected },
    sessionConfig(),
  );
  return readPurposeProposal(data);
}

export async function applyPurposeProposal(
  projectId: number,
  proposalId: string,
  revision: number,
): Promise<ProposalApplyStatus> {
  if (!purposeProposalEnabled()) throw new ApiError('Automatic purpose assignment is unavailable.');
  return applyProposal('purpose', projectId, proposalId, revision);
}
