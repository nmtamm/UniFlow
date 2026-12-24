import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { CycleTrackingSnapshot } from '@/types';
import { FinalReport } from './FinalReport';
import { MarkdownPreview } from './MarkdownPreview';

const baseSnapshot: CycleTrackingSnapshot = {
  cycle: {
    id: 'c1',
    projectId: 1,
    name: 'Q4 2026 Review',
    startDate: '2026-10-01',
    endDate: '2026-12-31',
    timeSpan: '2026-10-01 – 2026-12-31',
    deadline: '2027-01-10T16:59:00.000Z',
    status: 'completed',
    targetCount: 2,
    memberSubmitted: true,
    hasPending: false,
  },
  memberAssignments: [],
  pendingReviewers: [],
  reviewees: [
    {
      id: '10',
      name: 'Alice',
      role: 'member',
      excluded: false,
      status: 'normal',
      tasksCount: 3,
      hasSubmittedSelf: true,
      peers: [],
      peersSubmittedCount: 0,
      defaultPoints: 5,
      selfCalibratedPoints: 5,
      isCalibrated: true,
      finalRating: 5,
      stats: { completion: '100%', onTime: '80%' },
      tasks: [
        {
          id: 1,
          title: 'Build auth module',
          status: 'On-Time',
          selfWeight: 'normal',
          managerWeight: 'heavy',
          deadline: '2026-11-10',
          completionTime: '2026-11-09',
          managerReview: 'Solid delivery',
        },
        {
          id: 2,
          title: 'Pending docs',
          status: 'Pending',
          selfWeight: 'light',
          managerWeight: 'light',
          deadline: '2026-12-20',
          completionTime: '—',
          managerReview: 'Still open',
        },
        {
          id: 3,
          title: 'Late fix',
          status: 'Late',
          selfWeight: 'normal',
          managerWeight: 'normal',
          deadline: '2026-11-15',
          completionTime: '2026-11-18',
          managerReview: 'Resolved after deadline',
        },
      ],
      selfReportMarkdown: 'Self report',
      peerReports: [],
      managerReportMarkdown: '# Final Summary\n## Strengths\n### Details\n---\n- Delivered auth\nGreat work.',
    },
    {
      id: '11',
      name: 'Bob',
      role: 'member',
      excluded: false,
      status: 'no_tasks',
      tasksCount: 0,
      hasSubmittedSelf: false,
      peers: [],
      peersSubmittedCount: 0,
      defaultPoints: 0,
      selfCalibratedPoints: 0,
      isCalibrated: false,
      finalRating: null,
      stats: { completion: '0%', onTime: '0%' },
      tasks: [],
      selfReportMarkdown: '',
      peerReports: [],
      managerReportMarkdown: 'Draft evaluation',
    },
  ],
};

describe('MarkdownPreview', () => {
  it('renders headings, horizontal rules, list items, paragraphs, and unframed mode', () => {
    const { container } = render(
      <MarkdownPreview
        framed={false}
        text={'# H1\n## H2\n### H3\n\n---\n- Bullet item\n\nParagraph text'}
      />,
    );
    expect(container.querySelector('.md-preview-box.unframed')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'H1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'H2' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'H3' })).toBeInTheDocument();
    expect(container.querySelector('hr')).toBeInTheDocument();
    expect(screen.getByText('Bullet item')).toBeInTheDocument();
    expect(screen.getByText('Paragraph text')).toBeInTheDocument();
  });

  it('renders asterisk bullets, bold, italic quotes, and GFM markdown accurately', () => {
    const { container } = render(
      <MarkdownPreview
        text={[
          '* **Completion Rate:** 100%',
          '* **Design Backend Services #1** *(Weight: Light | Status: On-Time)*',
          '  Delivered on schedule. Manager review recorded: *"okk"*.',
        ].join('\n')}
      />,
    );
    const items = container.querySelectorAll('ul > li');
    expect(items).toHaveLength(2);
    expect(container.querySelector('strong')?.textContent).toBe('Completion Rate:');
    const italics = Array.from(container.querySelectorAll('em')).map((el) => el.textContent);
    expect(italics).toContain('(Weight: Light | Status: On-Time)');
    expect(italics).toContain('"okk"');
  });
});

describe('FinalReport', () => {
  it('renders empty state when no active reviewees exist', async () => {
    const user = userEvent.setup();
    const onReturn = vi.fn();
    render(
      <FinalReport
        isManager
        currentUserId="7"
        snapshot={{ ...baseSnapshot, reviewees: [] }}
        onReturn={onReturn}
        onExport={vi.fn()}
      />,
    );
    expect(
      screen.getByText('No finalized report data available for this cycle yet.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Return to cycle overview' }));
    expect(onReturn).toHaveBeenCalled();
  });

  it('allows manager to switch reviewees, inspect tasks, sort, and export reports', async () => {
    const user = userEvent.setup();
    const onExport = vi.fn().mockResolvedValue(undefined);
    const onReturn = vi.fn();

    render(
      <FinalReport
        isManager
        currentUserId="7"
        snapshot={baseSnapshot}
        members={[{ id: 10, name: 'Alice', fullName: 'Alice', initials: 'AL', avatarColor: '#4361ee' }]}
        onReturn={onReturn}
        onExport={onExport}
      />,
    );

    expect(screen.getByText('1/2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Alice/ }));
    expect(screen.getByRole('heading', { level: 3, name: 'Alice' })).toBeInTheDocument();

    // Master-detail Assigned tasks panel shows first task and calibrated weight
    expect(screen.getByText('Solid delivery')).toBeInTheDocument();
    expect(screen.getByText('Calibrated weight')).toBeInTheDocument();
    expect(screen.getByText(/Heavy \(3 pts\) · Self: 2 pts/)).toBeInTheDocument();

    // Select Pending task in list
    await user.click(screen.getByRole('button', { name: /Pending docs/ }));
    expect(screen.getByText('Still open')).toBeInTheDocument();
    expect(screen.getByText('Pending, 0 pts')).toBeInTheDocument();

    // Export actions
    await user.click(screen.getByRole('button', { name: 'Export PDF' }));
    await user.click(screen.getByRole('button', { name: 'Export DOCX' }));
    await user.click(screen.getByRole('button', { name: 'Export Markdown' }));
    expect(onExport).toHaveBeenCalledWith('10', 'pdf');
    expect(onExport).toHaveBeenCalledWith('10', 'docx');
    expect(onExport).toHaveBeenCalledWith('10', 'markdown');

    // Switch to Bob via keyboard
    const bobCard = screen.getByRole('button', { name: /Bob/ });
    bobCard.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByText('No tasks logged yet.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Return to cycle overview' }));
    expect(onReturn).toHaveBeenCalled();
  });

  it('renders member view locked to currentUserId without team selector', () => {
    render(
      <FinalReport
        isManager={false}
        currentUserId="10"
        snapshot={baseSnapshot}
        onReturn={vi.fn()}
        onExport={vi.fn()}
      />,
    );
    expect(screen.queryByText('Team Final Reports')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Alice' })).toBeInTheDocument();
  });
});
