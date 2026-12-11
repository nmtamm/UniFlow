import axios from 'axios';
import type {
  SummaryCheckpointItem,
  SummaryDepth,
} from '@/types';

import { apiRoot as API_URL, sessionConfig, fail } from './client';
import {
  toSummaryCheckpointItem,
  type SummarizeInput,
  type SummaryCheckpointResponse,
} from './dto/summary.dto';

export type * from './dto/summary.dto';

export async function getProjectCheckpoints(
  user_id: number,
  projectId: number,
): Promise<SummaryCheckpointItem[]> {
  try {
    const { data } = await axios.get<SummaryCheckpointResponse[]>(
      `${API_URL}/${user_id}/projects/${projectId}/summary/checkpoints`,
      sessionConfig(),
    );
    return data.map(toSummaryCheckpointItem);
  } catch (err) {
    return [];
  }
}

export async function triggerSummarize(
  user_id: number,
  projectId: number,
  depth?: SummaryDepth,
): Promise<{ status: string; projectId: number, message?: string | null }> {
  const body: SummarizeInput | undefined = depth ? { depth } : undefined;
  const { data } = await axios.post<{ status: string; project_id: number, message: string }>(
    `${API_URL}/${user_id}/projects/${projectId}/summarize`,
    body,
    sessionConfig(),
  );
  return { status: data.status, projectId: data.project_id, message: data.message };
}
