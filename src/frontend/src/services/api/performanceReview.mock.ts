import type {
  CreateCycleInput,
  CycleTrackingSnapshot,
  Member,
  ResolveDeadlineInput,
  UpsertReviewReportInput,
  UpdateTaskWeightInput,
  PublishFinalReviewInput,
  SendCycleReminderPayload,
  AiPerformanceReportInput,
} from '@/types';
import { useSessionStore } from '@/stores/sessionStore';
import { ApiError } from './client';
import { avatarColorFor, initialsFor } from '@/utils/account';

// Feature-only preview state. Reloading the page starts a new preview session.
const snapshots = new Map<string, CycleTrackingSnapshot>();
const seededProjects = new Set<number>();
const currentMember = () => useSessionStore.getState().session?.member;
const currentUserId = () => String(currentMember()?.id ?? 7);
const key = (projectId: number, cycleId: string) => `${projectId}:${cycleId}`;

function isMemberNamed(member: Pick<Member, 'name' | 'fullName'> | undefined, target: string) {
  if (!member) return false;
  const t = target.toLowerCase();
  return member.name.toLowerCase() === t || member.fullName.toLowerCase() === t;
}

function makeMockMember(id: number, name: string): Member {
  return {
    id,
    name,
    fullName: name,
    initials: initialsFor(name),
    avatarColor: avatarColorFor(name),
  };
}

function effectiveUserId(snapshot: CycleTrackingSnapshot): string {
  const uid = currentUserId();
  if (
    snapshot.reviewees.some((r) => r.id === uid) ||
    snapshot.pendingReviewers.some((p) => p.reviewerId === uid)
  ) {
    return uid;
  }
  const current = currentMember();
  const matched = snapshot.reviewees.find(
    (r) => isMemberNamed(current, r.name),
  );
  return matched ? matched.id : uid;
}

function ensureSeeded(projectId: number) {
  if (import.meta.env.VITEST || seededProjects.has(projectId)) return;
  seedPerformanceReviewPreview(projectId);
}

/** Populates realistic sample cycles covering every status and feature in preview mode. */
export function seedPerformanceReviewPreview(projectId: number) {
  seededProjects.add(projectId);
  const current = currentMember();
  const loggedInAsPhat = isMemberNamed(current, 'hdhphat');
  const loggedInAsHau = isMemberNamed(current, 'tthau');

  const meId = loggedInAsPhat || loggedInAsHau ? '-3' : String(current?.id ?? 7);
  const meName =
    loggedInAsPhat || loggedInAsHau ? 'Manager' : (current?.fullName ?? current?.name ?? 'Manager');
  const phatId = loggedInAsPhat ? String(current!.id) : '-1';
  const hauId = loggedInAsHau ? String(current!.id) : '-2';

  const completedId = `preview-completed-${projectId}`;
  const q2CompletedId = `preview-q2-${projectId}`;
  const readyId = `preview-ready-${projectId}`;
  const activeId = `preview-active-${projectId}`;
  const overdueId = `preview-overdue-${projectId}`;

  const completedSnapshot: CycleTrackingSnapshot = {
    cycle: {
      id: completedId,
      projectId,
      name: 'Q3 2026 Performance Review',
      startDate: '2026-07-01',
      endDate: '2026-09-30',
      timeSpan: '2026-07-01 – 2026-09-30',
      deadline: '2026-10-14T16:59:00.000Z',
      status: 'completed',
      targetCount: 3,
      memberSubmitted: true,
      hasPending: false,
    },
    reviewees: [
      {
        id: meId,
        name: meName,
        role: 'manager',
        excluded: false,
        status: 'normal',
        tasksCount: 3,
        hasSubmittedSelf: true,
        peers: [phatId, hauId],
        peersSubmittedCount: 2,
        defaultPoints: 7,
        selfCalibratedPoints: 7,
        isCalibrated: true,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 101,
            title: 'Finalize API contract & sprint milestones',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: '2026-08-15',
            completionTime: '2026-08-14',
            managerReview: 'Clear architecture specs and timely unblocking.',
          },
          {
            id: 102,
            title: 'Coordinate cross-team release readiness',
            status: 'On-Time',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: '2026-09-10',
            completionTime: '2026-09-09',
            managerReview: 'Smooth coordination across backend and frontend.',
          },
        ],
        selfReportMarkdown:
          '### Self-Review\n- Delivered Q3 roadmap milestones on schedule.\n- Improved PR review turnaround across the squad.',
        peerReports: [
          {
            reviewerId: phatId,
            reviewerName: 'hdhphat',
            submitted: true,
            submittedAt: '2026-10-10T09:15:00.000Z',
            markdown: 'Very responsive during release crunch and clear on priorities.',
          },
          {
            reviewerId: hauId,
            reviewerName: 'tthau',
            submitted: true,
            submittedAt: '2026-10-11T14:20:00.000Z',
            markdown: 'Great mentorship on database schema migrations.',
          },
        ],
        managerReportMarkdown:
          '# Q3 2026 Final Review — ' +
          meName +
          '\n\n## Highlights\n- Consistent delivery across all Q3 milestones (100% on-time).\n- Strong technical leadership and unblocking.\n\n## Next Quarter Focus\n- Delegate routine triage to free time for Q4 architecture.',
        finalRating: 5,
      },
      {
        id: phatId,
        name: 'hdhphat',
        role: 'member',
        excluded: false,
        status: 'normal',
        tasksCount: 4,
        hasSubmittedSelf: true,
        peers: [meId, hauId],
        peersSubmittedCount: 2,
        defaultPoints: 8,
        selfCalibratedPoints: 9,
        isCalibrated: true,
        stats: { completion: '100%', onTime: '75%' },
        tasks: [
          {
            id: 103,
            title: 'Implement task board filtering & keyboard shortcuts',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: '2026-08-20',
            completionTime: '2026-08-19',
            managerReview: 'Clean UX and solid unit tests.',
          },
          {
            id: 104,
            title: 'Refactor notification polling to WebSocket',
            status: 'Late',
            selfWeight: 'normal',
            managerWeight: 'heavy',
            deadline: '2026-09-18',
            completionTime: '2026-09-20',
            managerReview: 'Slightly late due to edge-case reconnection handling, high quality.',
          },
        ],
        selfReportMarkdown:
          '### Key Contributions\n- Shipped **board filtering** and keyboard navigation (`J/K`, `/`) ahead of UX sign-off.\n- Migrated notification polling to **WebSocket** with exponential backoff.\n\n### Reflection\n- Working on earlier integration testing to catch payload edge cases before freeze.',
        peerReports: [
          {
            reviewerId: meId,
            reviewerName: meName,
            submitted: true,
            submittedAt: '2026-10-12T11:00:00.000Z',
            markdown:
              '### Peer Feedback\n- **Ownership:** Strong end-to-end ownership on frontend features and great attention to detail.\n- **Craft:** Clean component abstractions that teammates could reuse immediately.',
          },
          {
            reviewerId: hauId,
            reviewerName: 'tthau',
            submitted: true,
            submittedAt: '2026-10-12T16:40:00.000Z',
            markdown:
              '### Collaboration\n- Always quick to pair when debugging API payload mismatches.\n- Helpful PR reviews with concrete refactoring suggestions.',
          },
        ],
        managerReportMarkdown:
          '# Q3 2026 Final Review — hdhphat\n\n## Highlights\n- High-impact frontend delivery, especially task board ergonomics.\n\n## Growth Areas\n- Flag scope creep 2–3 days earlier when edge cases appear.',
        finalRating: 4,
      },
      {
        id: hauId,
        name: 'tthau',
        role: 'member',
        excluded: false,
        status: 'normal',
        tasksCount: 3,
        hasSubmittedSelf: true,
        peers: [meId, phatId],
        peersSubmittedCount: 2,
        defaultPoints: 6,
        selfCalibratedPoints: 6,
        isCalibrated: true,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 105,
            title: 'Automate Discord reminder scheduler',
            status: 'On-Time',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: '2026-08-28',
            completionTime: '2026-08-27',
            managerReview: 'Reliable background job with clean logging.',
          },
        ],
        selfReportMarkdown:
          '### Key Contributions\n- Stabilized **Discord reminder jobs** and added dead-letter retry coverage.\n- Reduced duplicate webhook alerts to zero across 3 sprints.\n\n### Next Focus\n- Expand automated integration test coverage for scheduler edge cases.',
        peerReports: [
          {
            reviewerId: meId,
            reviewerName: meName,
            submitted: true,
            submittedAt: '2026-10-11T08:30:00.000Z',
            markdown:
              '### Peer Feedback\n- **Reliability:** Dependable execution and thorough error handling.\n- **Delivery:** Hit every sprint deadline without regressions.',
          },
          {
            reviewerId: phatId,
            reviewerName: 'hdhphat',
            submitted: true,
            submittedAt: '2026-10-13T10:05:00.000Z',
            markdown:
              '### Collaboration\n- Easy to collaborate with on webhook payloads and schema contracts.\n- Clear async updates in Discord threads.',
          },
        ],
        managerReportMarkdown:
          '# Q3 2026 Final Review — tthau\n\n## Highlights\n- 100% on-time delivery across backend automation tasks.\n\n## Next Quarter Focus\n- Take ownership of integration test coverage.',
        finalRating: 4,
      },
    ],
    pendingReviewers: [],
    memberAssignments: [],
  };
  refresh(completedSnapshot);
  snapshots.set(key(projectId, completedId), completedSnapshot);

  const activeSnapshot: CycleTrackingSnapshot = {
    cycle: {
      id: activeId,
      projectId,
      name: 'Nov 2026 Sprint & Delivery Review',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      timeSpan: '2026-11-01 – 2026-11-30',
      deadline: '2026-12-22T16:59:00.000Z',
      status: 'peer_reviewing',
      targetCount: 3,
      memberSubmitted: false,
      hasPending: true,
    },
    reviewees: [
      {
        id: meId,
        name: meName,
        role: 'manager',
        excluded: false,
        status: 'normal',
        tasksCount: 3,
        hasSubmittedSelf: true,
        peers: [phatId, hauId],
        peersSubmittedCount: 1,
        defaultPoints: 6,
        selfCalibratedPoints: 6,
        isCalibrated: false,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 201,
            title: 'Design Performance Review calibration workflow',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: '2026-11-18',
            completionTime: '2026-11-17',
            managerReview: 'Well-structured evaluation flow.',
          },
        ],
        selfReportMarkdown: '### Self-Review\n- Led sprint planning and unblocked PR reviews.',
        peerReports: [
          {
            reviewerId: phatId,
            reviewerName: 'hdhphat',
            submitted: true,
            submittedAt: '2026-12-05T10:15:00.000Z',
            markdown: 'Clear direction and fast feedback on UI iterations.',
          },
          {
            reviewerId: hauId,
            reviewerName: 'tthau',
            submitted: false,
            submittedAt: null,
            markdown: '',
          },
        ],
        managerReportMarkdown: '',
        finalRating: null,
      },
      {
        id: phatId,
        name: 'hdhphat',
        role: 'member',
        excluded: false,
        status: 'normal',
        tasksCount: 4,
        hasSubmittedSelf: true,
        peers: [meId, hauId],
        peersSubmittedCount: 1,
        defaultPoints: 8,
        selfCalibratedPoints: 9,
        isCalibrated: false,
        stats: { completion: '75%', onTime: '67%' },
        tasks: [
          {
            id: 202,
            title: 'Build DateTimePicker & unify modal styling',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: '2026-11-15',
            completionTime: '2026-11-14',
            managerReview: 'Consistent clay theme and keyboard accessibility.',
          },
          {
            id: 203,
            title: 'Add extraction attachment persistence',
            status: 'Late',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: '2026-11-22',
            completionTime: '2026-11-24',
            managerReview: 'Resolved multipart upload edge cases.',
          },
          {
            id: 204,
            title: 'Optimize task board initial query cache',
            status: 'Pending',
            selfWeight: 'light',
            managerWeight: 'normal',
            deadline: '2026-11-29',
            completionTime: '—',
            managerReview: '',
          },
        ],
        selfReportMarkdown:
          '### Self-Review\n- Built reusable UI components and improved modal accessibility.\n- Continuing to optimize query caching.',
        peerReports: [
          {
            reviewerId: meId,
            reviewerName: meName,
            submitted: false,
            submittedAt: null,
            markdown: '',
          },
          {
            reviewerId: hauId,
            reviewerName: 'tthau',
            submitted: true,
            submittedAt: '2026-12-06T09:00:00.000Z',
            markdown: 'Solid collaboration on API schema alignment and quick bug fixes.',
          },
        ],
        managerReportMarkdown: '',
        finalRating: null,
      },
      {
        id: hauId,
        name: 'tthau',
        role: 'member',
        excluded: false,
        status: 'low_tasks',
        tasksCount: 2,
        hasSubmittedSelf: false,
        peers: [meId, phatId],
        peersSubmittedCount: 1,
        defaultPoints: 4,
        selfCalibratedPoints: null,
        isCalibrated: false,
        stats: { completion: '100%', onTime: '50%' },
        tasks: [
          {
            id: 205,
            title: 'Configure Tailscale SQL health check',
            status: 'On-Time',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: '2026-11-12',
            completionTime: '2026-11-12',
            managerReview: '',
          },
          {
            id: 206,
            title: 'Add project API key rotation trigger',
            status: 'Late',
            selfWeight: 'normal',
            managerWeight: 'light',
            deadline: '2026-11-25',
            completionTime: '2026-11-26',
            managerReview: '',
          },
        ],
        selfReportMarkdown: '',
        peerReports: [
          {
            reviewerId: meId,
            reviewerName: meName,
            submitted: true,
            submittedAt: '2026-12-06T15:30:00.000Z',
            markdown: 'Reliable backend diagnostics and clear documentation.',
          },
          {
            reviewerId: phatId,
            reviewerName: 'hdhphat',
            submitted: false,
            submittedAt: null,
            markdown: '',
          },
        ],
        managerReportMarkdown: '',
        finalRating: null,
      },
    ],
    pendingReviewers: [
      {
        id: `peer-${meId}-${hauId}`,
        revieweeId: meId,
        revieweeName: meName,
        reviewerId: hauId,
        reviewerName: 'tthau',
        type: 'Peer Review',
        skipped: false,
      },
      {
        id: `peer-${phatId}-${meId}`,
        revieweeId: phatId,
        revieweeName: 'hdhphat',
        reviewerId: meId,
        reviewerName: meName,
        type: 'Peer Review',
        skipped: false,
      },
      {
        id: `self-${hauId}`,
        revieweeId: hauId,
        revieweeName: 'tthau',
        reviewerId: hauId,
        reviewerName: 'tthau',
        type: 'Self-Review',
        skipped: false,
      },
      {
        id: `peer-${hauId}-${phatId}`,
        revieweeId: hauId,
        revieweeName: 'tthau',
        reviewerId: phatId,
        reviewerName: 'hdhphat',
        type: 'Peer Review',
        skipped: false,
      },
    ],
    memberAssignments: [],
  };
  refresh(activeSnapshot);
  snapshots.set(key(projectId, activeId), activeSnapshot);

  const overdueSnapshot: CycleTrackingSnapshot = {
    cycle: {
      id: overdueId,
      projectId,
      name: 'Oct 2026 Overdue Calibration',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      timeSpan: '2026-10-01 – 2026-10-31',
      deadline: '2026-11-15T16:59:00.000Z',
      status: 'manager_reviewing',
      targetCount: 2,
      memberSubmitted: false,
      hasPending: true,
    },
    reviewees: [
      {
        id: phatId,
        name: 'hdhphat',
        role: 'member',
        excluded: false,
        status: 'normal',
        tasksCount: 3,
        hasSubmittedSelf: true,
        peers: [meId, hauId],
        peersSubmittedCount: 2,
        defaultPoints: 7,
        selfCalibratedPoints: 7,
        isCalibrated: true,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 301,
            title: 'Deliver sprint retrospective analytics',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: '2026-10-24',
            completionTime: '2026-10-23',
            managerReview: 'Ready for calibration.',
          },
        ],
        selfReportMarkdown: '### Self-Review\n- Delivered analytics ahead of schedule.',
        peerReports: [
          {
            reviewerId: meId,
            reviewerName: meName,
            submitted: true,
            submittedAt: '2026-11-10T11:00:00.000Z',
            markdown: 'Very strong October sprint.',
          },
          {
            reviewerId: hauId,
            reviewerName: 'tthau',
            submitted: true,
            submittedAt: '2026-11-11T13:00:00.000Z',
            markdown: 'Clean charts and accurate metrics.',
          },
        ],
        managerReportMarkdown:
          '# Oct 2026 Review — hdhphat\n\n- Strong execution and 100% on-time delivery.',
        finalRating: 5,
      },
      {
        id: hauId,
        name: 'tthau',
        role: 'member',
        excluded: false,
        status: 'no_tasks',
        tasksCount: 0,
        hasSubmittedSelf: false,
        peers: [meId, phatId],
        peersSubmittedCount: 0,
        defaultPoints: 0,
        selfCalibratedPoints: null,
        isCalibrated: false,
        stats: { completion: '0%', onTime: '0%' },
        tasks: [],
        selfReportMarkdown: 'Draft self-review notes before manager skipped.',
        peerReports: [
          {
            reviewerId: meId,
            reviewerName: meName,
            submitted: false,
            submittedAt: null,
            markdown: 'Draft notes on cross-project infrastructure support before manager skipped.',
          },
          {
            reviewerId: phatId,
            reviewerName: 'hdhphat',
            submitted: false,
            submittedAt: null,
            markdown: 'Draft peer review for tthau before manager skipped.',
          },
        ],
        managerReportMarkdown: '',
        finalRating: null,
      },
    ],
    pendingReviewers: [
      {
        id: `peer-${hauId}-${meId}-oct`,
        revieweeId: hauId,
        revieweeName: 'tthau',
        reviewerId: meId,
        reviewerName: meName,
        type: 'Peer Review',
        skipped: true,
      },
      {
        id: `self-${hauId}-oct`,
        revieweeId: hauId,
        revieweeName: 'tthau',
        reviewerId: hauId,
        reviewerName: 'tthau',
        type: 'Self-Review',
        skipped: true,
      },
      {
        id: `peer-${hauId}-${phatId}-oct`,
        revieweeId: hauId,
        revieweeName: 'tthau',
        reviewerId: phatId,
        reviewerName: 'hdhphat',
        type: 'Peer Review',
        skipped: true,
      },
    ],
    memberAssignments: [],
  };
  refresh(overdueSnapshot);
  snapshots.set(key(projectId, overdueId), overdueSnapshot);

  const readySnapshot: CycleTrackingSnapshot = {
    cycle: {
      id: readyId,
      projectId,
      name: 'Dec 2026 Sprint 2 Review',
      startDate: '2026-11-15',
      endDate: '2026-12-05',
      timeSpan: '2026-11-15 – 2026-12-05',
      deadline: '2026-12-18T16:59:00.000Z',
      status: 'peer_reviewing',
      targetCount: 2,
      memberSubmitted: true,
      hasPending: false,
    },
    reviewees: [
      {
        id: phatId,
        name: 'hdhphat',
        role: 'member',
        excluded: false,
        status: 'normal',
        tasksCount: 3,
        hasSubmittedSelf: true,
        peers: [hauId],
        peersSubmittedCount: 1,
        defaultPoints: 7,
        selfCalibratedPoints: 8,
        isCalibrated: false,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 401,
            title: 'Redesign Performance Review workspace & stage overview',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: '2026-12-03',
            completionTime: '2026-12-02',
            managerReview: 'Cohesive layout and strong attention to role clarity.',
          },
          {
            id: 402,
            title: 'Unify Avatar & DateTimePicker components',
            status: 'On-Time',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: '2026-12-05',
            completionTime: '2026-12-04',
            managerReview: 'Clean reusable UI primitives with full Vitest coverage.',
          },
        ],
        selfReportMarkdown:
          '### Sprint 2 Summary\n- Delivered the **Performance Review workspace redesign** and unified shared UI components (`Avatar`, `DateTimePicker`).\n- Kept **100% on-time** delivery across all assigned tickets.\n\n### What Went Well\n- Fast iteration loop with `tthau` on API date validation parity.',
        peerReports: [
          {
            reviewerId: hauId,
            reviewerName: 'tthau',
            submitted: true,
            submittedAt: '2026-12-07T09:15:00.000Z',
            markdown:
              '### Peer Review — hdhphat\n- **Strengths:** Proactively caught UTC vs `+07:00` deadline edge cases early.\n- **Collaboration:** Very clear UI specs and responsive on PR feedback.',
          },
        ],
        managerReportMarkdown: '',
        finalRating: null,
      },
      {
        id: hauId,
        name: 'tthau',
        role: 'member',
        excluded: false,
        status: 'normal',
        tasksCount: 2,
        hasSubmittedSelf: true,
        peers: [phatId],
        peersSubmittedCount: 1,
        defaultPoints: 5,
        selfCalibratedPoints: 5,
        isCalibrated: false,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 403,
            title: 'Add backend deadline & manager exclusion validators',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: '2026-12-04',
            completionTime: '2026-12-03',
            managerReview: 'Solid Pydantic + service-layer guards with unit tests.',
          },
        ],
        selfReportMarkdown:
          '### Sprint 2 Summary\n- Implemented **backend parity validators** for cycle deadlines, non-empty assignments, and manager exclusion.\n- Added regression tests covering 422/400/409 responses.\n\n### Next Step\n- Pair on end-to-end smoke checks before demo.',
        peerReports: [
          {
            reviewerId: phatId,
            reviewerName: 'hdhphat',
            submitted: true,
            submittedAt: '2026-12-07T11:40:00.000Z',
            markdown:
              '### Peer Review — tthau\n- **Impact:** Fast turnaround on backend validation endpoints unblocked frontend testing.\n- **Quality:** Well-structured error messages that map cleanly to UI alerts.',
          },
        ],
        managerReportMarkdown: '',
        finalRating: null,
      },
    ],
    pendingReviewers: [],
    memberAssignments: [],
  };
  refresh(readySnapshot);
  snapshots.set(key(projectId, readyId), readySnapshot);

  const q2CompletedSnapshot: CycleTrackingSnapshot = {
    cycle: {
      id: q2CompletedId,
      projectId,
      name: 'Q2 2026 Mid-Year Calibration',
      startDate: '2026-04-01',
      endDate: '2026-06-30',
      timeSpan: '2026-04-01 – 2026-06-30',
      deadline: '2026-07-12T16:59:00.000Z',
      status: 'completed',
      targetCount: 2,
      memberSubmitted: true,
      hasPending: false,
    },
    reviewees: [
      {
        id: phatId,
        name: 'hdhphat',
        role: 'member',
        excluded: false,
        status: 'normal',
        tasksCount: 3,
        hasSubmittedSelf: true,
        peers: [hauId],
        peersSubmittedCount: 1,
        defaultPoints: 7,
        selfCalibratedPoints: 7,
        isCalibrated: true,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 501,
            title: 'Build initial Kanban board drag-and-drop',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: '2026-05-20',
            completionTime: '2026-05-19',
            managerReview: 'Smooth DnD interactions and clean state persistence.',
          },
        ],
        selfReportMarkdown:
          '### Mid-Year Self-Review\n- Built the **core Kanban board** and established component conventions.\n- Mentored teammates on TypeScript strictness.',
        peerReports: [
          {
            reviewerId: hauId,
            reviewerName: 'tthau',
            submitted: true,
            submittedAt: '2026-07-08T10:00:00.000Z',
            markdown:
              '### Peer Feedback\n- Great velocity during Q2 foundation sprint and clean code structure.',
          },
        ],
        managerReportMarkdown:
          '# Q2 2026 Final Review — hdhphat\n\n## Summary\n- **Outstanding** ownership of the frontend architecture from scratch.\n\n## Action Items\n- Lead UI polish & accessibility standards in Q3.',
        finalRating: 5,
      },
      {
        id: hauId,
        name: 'tthau',
        role: 'member',
        excluded: false,
        status: 'low_tasks',
        tasksCount: 2,
        hasSubmittedSelf: true,
        peers: [phatId],
        peersSubmittedCount: 1,
        defaultPoints: 4,
        selfCalibratedPoints: 4,
        isCalibrated: true,
        stats: { completion: '100%', onTime: '50%' },
        tasks: [
          {
            id: 502,
            title: 'Set up SQL Server connection pooling & auth middleware',
            status: 'Late',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: '2026-06-10',
            completionTime: '2026-06-12',
            managerReview: 'Needed extra time for Tailscale SQL tunnel setup; stable once landed.',
          },
        ],
        selfReportMarkdown:
          '### Mid-Year Self-Review\n- Configured **SQL Server pooling** and auth middleware.\n- Improving estimation buffer for infra/network tasks.',
        peerReports: [
          {
            reviewerId: phatId,
            reviewerName: 'hdhphat',
            submitted: true,
            submittedAt: '2026-07-09T14:15:00.000Z',
            markdown:
              '### Peer Feedback\n- Solid backend troubleshooting once environment issues were isolated.',
          },
        ],
        managerReportMarkdown:
          '# Q2 2026 Final Review — tthau\n\n## Summary\n- **Meets Expectations** — reliable infrastructure work despite early environment blockers.\n\n## Growth Focus\n- Surface external blockers earlier in standups.',
        finalRating: 3,
      },
    ],
    pendingReviewers: [],
    memberAssignments: [],
  };
  refresh(q2CompletedSnapshot);
  snapshots.set(key(projectId, q2CompletedId), q2CompletedSnapshot);
}

export function previewMembers(): Member[] {
  const current = currentMember();
  if (isMemberNamed(current, 'hdhphat')) {
    return [current!, makeMockMember(-3, 'Manager'), makeMockMember(-2, 'tthau')];
  }
  if (isMemberNamed(current, 'tthau')) {
    return [current!, makeMockMember(-3, 'Manager'), makeMockMember(-1, 'hdhphat')];
  }
  return [
    current ?? makeMockMember(7, 'Manager'),
    makeMockMember(-1, 'hdhphat'),
    makeMockMember(-2, 'tthau'),
  ];
}

function load(projectId: number, cycleId: string) {
  ensureSeeded(projectId);
  const snapshot = snapshots.get(key(projectId, cycleId));
  if (!snapshot) throw new ApiError('Review cycle not found.', 404);
  return snapshot;
}

function refresh(snapshot: CycleTrackingSnapshot) {
  if (
    snapshot.cycle.status === 'peer_reviewing' &&
    Date.parse(snapshot.cycle.deadline) <= Date.now()
  ) {
    snapshot.cycle.status = 'manager_reviewing';
  }
  const uid = effectiveUserId(snapshot);
  snapshot.cycle.hasPending = snapshot.pendingReviewers.some((item) => !item.skipped);
  snapshot.memberAssignments = snapshot.reviewees.flatMap((reviewee) => {
    if (reviewee.excluded) return [];
    const isSelf = reviewee.id === uid;
    const peer = reviewee.peerReports.find((report) => report.reviewerId === uid);
    if (!isSelf && !peer) return [];
    const pending = snapshot.pendingReviewers.find(
      (item) => item.revieweeId === reviewee.id && item.reviewerId === uid,
    );
    return [
      {
        id: reviewee.id,
        name: reviewee.name,
        isSelf,
        submitted: isSelf ? reviewee.hasSubmittedSelf : Boolean(peer?.submitted),
        skipped: Boolean(pending?.skipped),
        stats: reviewee.stats,
        tasks: reviewee.tasks,
        draftMarkdown: isSelf ? reviewee.selfReportMarkdown : (peer?.markdown ?? ''),
      },
    ];
  });
  snapshot.cycle.memberSubmitted = snapshot.memberAssignments.every(
    (item) => item.submitted || item.skipped,
  );
}

export const performanceReviewPreview = {
  async listPerformanceCycles(projectId: number) {
    ensureSeeded(projectId);
    const items = [...snapshots.values()].filter((item) => item.cycle.projectId === projectId);
    items.forEach(refresh);
    const visible = items.filter((item) => {
      const uid = effectiveUserId(item);
      const excludedMember = item.reviewees.some(
        (reviewee) => reviewee.id === uid && reviewee.role !== 'manager' && reviewee.excluded,
      );
      if (excludedMember && item.memberAssignments.length === 0) return false;
      return true;
    });
    return structuredClone(visible.map((item) => item.cycle));
  },
  async deletePerformanceCycle(projectId: number, cycleId: string) {
    load(projectId, cycleId);
    snapshots.delete(key(projectId, cycleId));
    return { deleted: true, cycleId };
  },
  async createPerformanceCycle(projectId: number, input: CreateCycleInput) {
    const id = crypto.randomUUID();
    const members = previewMembers();
    const nameFor = (id: string) =>
      members.find((member) => String(member.id) === id)?.fullName ?? id;
    const snapshot: CycleTrackingSnapshot = {
      cycle: {
        id,
        projectId,
        name: input.name,
        startDate: input.startDate,
        endDate: input.endDate,
        timeSpan: `${input.startDate} – ${input.endDate}`,
        deadline: new Date(input.deadline).toISOString(),
        status: 'peer_reviewing',
        targetCount: input.assignments.filter((item) => !item.excluded).length,
        memberSubmitted: false,
        hasPending: false,
      },
      reviewees: input.assignments.map((item) => ({
        id: item.revieweeId,
        name: nameFor(item.revieweeId),
        role: item.revieweeId === currentUserId() ? 'manager' : 'member',
        excluded: item.excluded,
        status: 'no_tasks',
        tasksCount: 0,
        hasSubmittedSelf: false,
        peers: item.peerIds,
        peersSubmittedCount: 0,
        defaultPoints: 0,
        selfCalibratedPoints: null,
        isCalibrated: false,
        stats: { completion: '0%', onTime: '0%' },
        tasks: [],
        selfReportMarkdown: '',
        peerReports: item.peerIds.map((id) => ({
          reviewerId: id,
          reviewerName: nameFor(id),
          submitted: false,
          submittedAt: null,
          markdown: '',
        })),
        managerReportMarkdown: '',
        finalRating: null,
      })),
      pendingReviewers: [],
      memberAssignments: [],
    };
    for (const reviewee of snapshot.reviewees.filter((item) => !item.excluded)) {
      const reviewers =
        reviewee.role === 'manager' ? reviewee.peers : [reviewee.id, ...reviewee.peers];
      snapshot.pendingReviewers.push(
        ...reviewers.map((id) => ({
          id: id === reviewee.id ? `self-${id}` : `peer-${reviewee.id}-${id}`,
          revieweeId: reviewee.id,
          revieweeName: reviewee.name,
          reviewerId: id,
          reviewerName: nameFor(id),
          type: id === reviewee.id ? ('Self-Review' as const) : ('Peer Review' as const),
          skipped: false,
        })),
      );
    }
    refresh(snapshot);
    snapshots.set(key(projectId, id), snapshot);
    return structuredClone(snapshot.cycle);
  },
  async getPerformanceCycleTracking(projectId: number, cycleId: string) {
    const snapshot = load(projectId, cycleId);
    refresh(snapshot);
    return structuredClone(snapshot);
  },
  async resolvePerformanceCycleDeadline(
    projectId: number,
    cycleId: string,
    input: ResolveDeadlineInput,
  ) {
    const snapshot = load(projectId, cycleId);
    snapshot.cycle.deadline = new Date(input.extendedDeadline).toISOString();
    snapshot.cycle.status = 'peer_reviewing';
    snapshot.pendingReviewers.forEach((item) => {
      if (input.skippedReviewerIds.includes(item.id)) item.skipped = true;
    });
    refresh(snapshot);
    return structuredClone(snapshot.cycle);
  },
  async skipPendingPerformanceReviewers(projectId: number, cycleId: string, ids: string[]) {
    const snapshot = load(projectId, cycleId);
    snapshot.pendingReviewers.forEach((item) => {
      if (ids.includes(item.id)) item.skipped = true;
    });
    snapshot.cycle.status = 'manager_reviewing';
    refresh(snapshot);
    return structuredClone(snapshot.cycle);
  },
  async sendPerformanceReviewReminder(input: SendCycleReminderPayload) {
    const snapshot = load(input.projectId, input.cycleId);
    const uid = effectiveUserId(snapshot);
    const recipients = new Set(
      input.targets
        .filter(
          (target) =>
            target.reviewerId !== uid &&
            snapshot.pendingReviewers.some(
              (item) =>
                !item.skipped &&
                item.revieweeId === target.revieweeId &&
                item.reviewerId === target.reviewerId,
            ),
        )
        .map((item) => item.reviewerId),
    );
    return { sentCount: recipients.size, cycleId: input.cycleId };
  },
  async updateReviewTaskWeight(
    projectId: number,
    cycleId: string,
    userId: string,
    input: UpdateTaskWeightInput,
  ) {
    const reviewee = load(projectId, cycleId).reviewees.find((item) => item.id === userId);
    const task = reviewee?.tasks.find((item) => item.id === input.taskId);
    if (!task || !reviewee) throw new ApiError('Task not found.', 404);
    if (input.role === 'manager') task.managerWeight = input.weight;
    else task.selfWeight = input.weight;
    return {
      calibratedPoints: reviewee.tasks.reduce(
        (total, task) => total + { light: 1, normal: 2, heavy: 3 }[task.managerWeight],
        0,
      ),
    };
  },
  async upsertPerformanceReviewReport(
    projectId: number,
    cycleId: string,
    input: UpsertReviewReportInput,
  ) {
    const snapshot = load(projectId, cycleId);
    if (
      snapshot.cycle.status === 'manager_reviewing' ||
      snapshot.cycle.status === 'completed'
    ) {
      throw new ApiError('This cycle is now in Manager Reviewing and is read-only.', 409);
    }
    const uid = effectiveUserId(snapshot);
    const reviewee = snapshot.reviewees.find((item) => item.id === input.targetUserId);
    const pending = snapshot.pendingReviewers.find(
      (item) => item.revieweeId === input.targetUserId && item.reviewerId === uid,
    );
    if (!reviewee) throw new ApiError('Review is unavailable.', 409);
    const updatedAt = new Date().toISOString();
    if (input.kind === 'self') {
      reviewee.selfReportMarkdown = input.markdown;
      reviewee.hasSubmittedSelf = input.submit;
    } else {
      const peer = reviewee.peerReports.find((item) => item.reviewerId === uid);
      if (!peer) throw new ApiError('Review assignment not found.', 404);
      Object.assign(peer, {
        markdown: input.markdown,
        submitted: input.submit,
        submittedAt: input.submit ? updatedAt : null,
      });
      reviewee.peersSubmittedCount = reviewee.peerReports.filter((item) => item.submitted).length;
    }
    if (input.submit)
      snapshot.pendingReviewers = snapshot.pendingReviewers.filter((item) => item !== pending);
    refresh(snapshot);
    return { submitted: input.submit, updatedAt };
  },
  async publishFinalPerformanceReview(
    projectId: number,
    cycleId: string,
    userId: string,
    input: PublishFinalReviewInput,
  ) {
    const snapshot = load(projectId, cycleId);
    const reviewee = snapshot.reviewees.find((item) => item.id === userId);
    if (!reviewee) throw new ApiError('Reviewee not found.', 404);
    Object.assign(reviewee, {
      isCalibrated: true,
      finalRating: input.rating,
      managerReportMarkdown: input.markdown,
    });
    if (snapshot.reviewees.filter((item) => !item.excluded).every((item) => item.isCalibrated))
      snapshot.cycle.status = 'completed';
    return { published: true, rating: input.rating };
  },
  async generateAiPerformanceReport(
    _projectId: number,
    _cycleId: string,
    input: AiPerformanceReportInput,
  ) {
    if (input.mode === 'polish' && input.draftText.trim()) {
      return {
        markdown: `${input.draftText.trim()}\n\n### Summary\n- Key deliverables were completed with clear communication and measurable impact.`,
      };
    }
    return {
      markdown:
        input.draftText.trim() ||
        '### Key Highlights\n- Delivered core sprint tasks on schedule and collaborated effectively across the team.\n\n### Areas for Growth\n- Surface potential blockers earlier during weekly check-ins.',
    };
  },
  async exportFinalPerformanceReport(
    projectId: number,
    cycleId: string,
    userId: string,
    format: string,
  ) {
    if (format !== 'markdown')
      throw new ApiError(
        'Preview supports Markdown export. Enable the API to test PDF and DOCX.',
        501,
      );
    const reviewee = load(projectId, cycleId).reviewees.find((item) => item.id === userId);
    if (!reviewee) throw new ApiError('Reviewee not found.', 404);
    return new Blob([reviewee.managerReportMarkdown], { type: 'text/markdown' });
  },
};

export function resetPerformanceReviewPreview() {
  snapshots.clear();
  seededProjects.clear();
}
