import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/layout', () => ({
  Topbar: ({ title, actions }: { title: string; actions?: React.ReactNode }) => (
    <header>
      <h1>{title}</h1>
      <div>{actions}</div>
    </header>
  ),
}));

vi.mock('@/features/extraction', () => ({
  FetchMessagesButton: () => <button type="button">Fetch messages</button>,
  AiSummaryButton: () => <button type="button">AI summary</button>,
  TaskDivisionButton: () => <button type="button">Task division</button>,
  ExtractTasksButton: () => <button type="button">Extract tasks</button>,
  ExtractedTaskList: () => <div>Extracted task list</div>,
}));

import { ExtractionPage } from './ExtractionPage';

describe('ExtractionPage', () => {
  it('renders Topbar with ExtractTasksButton and ExtractedTaskList', () => {
    render(<ExtractionPage />);
    expect(screen.getByRole('heading', { name: 'Task extraction' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Extract tasks' })).toBeVisible();
    expect(screen.getByText('Extracted task list')).toBeVisible();
  });
});
