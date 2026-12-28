import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Member, Task } from '@/types';
import { ParentTaskSummary } from './ParentTaskSummary';

const baseTask: Task = {
  id: 12,
  projectId: 1,
  title: 'Ship onboarding flow',
  description: 'Ship onboarding flow',
  status: 'on-going',
  dueDate: '2026-12-30',
  assigneeId: 7,
  assignedDate: '2026-12-20',
  purpose: 'Launch prep',
  sprint: 'Sprint 4',
  isPersonal: false,
  parentId: null,
  childId: null,
  sprint_id: 4,
  purpose_id: 2,
  resources: ['https://example.com/spec.pdf', 'https://example.com/design.fig', '   '],
};

const owner: Member = {
  id: 7,
  name: 'Minh',
  fullName: 'Nguyen Minh',
  initials: 'NM',
  avatarColor: '#4361ee',
  role: 'member',
};

describe('ParentTaskSummary', () => {
  it('starts collapsed with assignee, deadline, and attachment count summary', () => {
    render(<ParentTaskSummary task={baseTask} projectName="UniFlow" owner={owner} />);

    const toggle = screen.getByRole('button', { name: /Parent task #12/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Ship onboarding flow')).toBeInTheDocument();
    expect(within(toggle).getByText(/Nguyen Minh/)).toBeInTheDocument();
    expect(screen.getByText(/2\sattachments/)).toBeInTheDocument();

    const detailsId = toggle.getAttribute('aria-controls');
    expect(detailsId).toBeTruthy();
    expect(document.getElementById(detailsId!)).toHaveAttribute('hidden');
  });

  it('expands details, deduplicates description matching title, and renders attachments', () => {
    render(<ParentTaskSummary task={baseTask} projectName="UniFlow" owner={owner} />);

    const toggle = screen.getByRole('button', { name: /Parent task #12/i });
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const detailsId = toggle.getAttribute('aria-controls');
    expect(document.getElementById(detailsId!)).not.toHaveAttribute('hidden');
    expect(screen.getByText('UniFlow')).toBeInTheDocument();
    expect(screen.getByText('Launch prep')).toBeInTheDocument();
    expect(screen.getByText('Sprint 4')).toBeInTheDocument();
    // Description matches title verbatim so it should not be duplicated as a paragraph.
    expect(screen.getAllByText('Ship onboarding flow')).toHaveLength(1);
    expect(screen.getByText('Attachments')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /spec\.pdf/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /design\.fig/i })).toBeInTheDocument();
  });

  it('shows distinct description and falls back cleanly for missing optional fields', () => {
    const minimalTask: Task = {
      id: 99,
      projectId: 2,
      title: 'Audit logs',
      description: 'Review retention policy across services.',
      status: 'to-do',
      dueDate: '',
      assigneeId: null,
      assignedDate: null,
      purpose: null,
      sprint: null,
      isPersonal: false,
      parentId: null,
      childId: null,
      sprint_id: null,
      purpose_id: null,
      resources: ['https://example.com/only-one'],
    };

    render(<ParentTaskSummary task={minimalTask} />);
    expect(within(screen.getByRole('button', { name: /Parent task #99/i })).getByText(/Unassigned/)).toBeInTheDocument();
    expect(screen.getByText(/1\sattachment\b/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Parent task #99/i }));
    expect(screen.getByText('Review retention policy across services.')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('No purpose')).toBeInTheDocument();
    expect(screen.getByText('No sprint')).toBeInTheDocument();
    expect(screen.getByText('No deadline')).toBeInTheDocument();
  });
});
