import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Button } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import type { CrawlRequest, CrawlResult, Platform, ProjectId, Role } from '@/types';

interface AddProjectModalProps {
  onClose: () => void;
  /** Skip the crawl and go straight to role confirmation for an existing project. */
  confirmRolesFor?: ProjectId;
}

const WINDOWS: Array<{ value: CrawlRequest['window']; label: string }> = [
  { value: '7d', label: 'Last 7 days (148 messages detected)' },
  { value: '24h', label: 'Last 24 hours (36 messages detected)' },
  { value: 'all', label: 'Since channel creation' },
];

/** Connect a Discord or Telegram channel, crawl it, then confirm the detected roles. */
export function AddProjectModal({ onClose, confirmRolesFor }: AddProjectModalProps) {
  const queryClient = useQueryClient();
  const showToast = useToast();
  const { setScope } = useProjectScope();
  const [request, setRequest] = useState<CrawlRequest>({
    platform: 'Discord',
    name: 'CS300_Sprint2_Mobile',
    channel: '#sprint-2-planning',
    window: '7d',
  });
  const [crawl, setCrawl] = useState<CrawlResult | null>(null);
  const [roles, setRoles] = useState<Record<string, Role>>({});

  const existing = useQuery({
    queryKey: ['projects', 'participants', confirmRolesFor],
    queryFn: () => api.projects.getProjectParticipants(confirmRolesFor!),
    enabled: Boolean(confirmRolesFor),
  });
  const result = confirmRolesFor ? existing.data : crawl;

  const initRoles = (data: CrawlResult) =>
    setRoles(Object.fromEntries(data.participants.map((p) => [p.member.id, p.suggestedRole])));

  const crawlMutation = useMutation({
    mutationFn: api.projects.crawlChannel,
    onSuccess: (data) => {
      setCrawl(data);
      initRoles(data);
      showToast('Messages crawled! Please confirm user roles for detected members.', 'info');
    },
  });

  const effectiveRoles = (data: CrawlResult) =>
    Object.keys(roles).length > 0
      ? roles
      : Object.fromEntries(data.participants.map((p) => [p.member.id, p.suggestedRole]));

  const finish = useMutation({
    mutationFn: async (data: CrawlResult) => {
      const finalRoles = effectiveRoles(data);
      if (confirmRolesFor) {
        await api.projects.confirmRoles(confirmRolesFor, finalRoles);
        return { roles: finalRoles, projectId: confirmRolesFor };
      }
      const project = await api.projects.createProject(request, finalRoles);
      return { roles: finalRoles, projectId: project.id };
    },
    onSuccess: ({ roles: finalRoles, projectId }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      const managers = Object.values(finalRoles).filter((r) => r === 'manager').length;
      const membersCount = Object.values(finalRoles).length - managers;
      showToast(
        `User roles confirmed! Project synced with ${managers} Manager${managers === 1 ? '' : 's'} & ${membersCount} Members.`,
        'success',
      );
      if (!confirmRolesFor) setScope(projectId);
      onClose();
    },
  });

  const onPrimary = () => {
    if (result) finish.mutate(result);
    else crawlMutation.mutate(request);
  };

  const platformButton = (platform: Platform, label: string) => (
    <Button
      variant={request.platform === platform ? 'primary' : 'ghost'}
      aria-pressed={request.platform === platform}
      onClick={() => setRequest((r) => ({ ...r, platform }))}
    >
      {label}
    </Button>
  );

  return (
    <Modal
      open
      onClose={onClose}
      icon="plus"
      iconStyle="solid"
      title={confirmRolesFor ? 'Confirm project roles' : 'Add project via Discord / Telegram'}
      subtitle="Crawl channel history & verify member roles upon completion"
      maxWidth={680}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="dark"
            onClick={onPrimary}
            disabled={
              crawlMutation.isPending ||
              finish.isPending ||
              (confirmRolesFor !== undefined && !result)
            }
          >
            {result
              ? confirmRolesFor
                ? 'Confirm user roles & open project'
                : 'Confirm user roles & finish →'
              : crawlMutation.isPending
                ? 'Crawling…'
                : 'Crawl messages & detect roles'}
          </Button>
        </>
      }
    >
      {crawlMutation.error && <div className="form-error">{crawlMutation.error.message}</div>}
      {finish.error && <div className="form-error">{finish.error.message}</div>}

      {!result && !confirmRolesFor && (
        <div className="stack">
          <div>
            <span className="field-label">Source messaging platform</span>
            <div className="row">
              {platformButton('Discord', 'Discord server channel')}
              {platformButton('Telegram', 'Telegram group chat')}
            </div>
          </div>
          <div className="form-grid-2">
            <div>
              <label className="field-label" htmlFor="new-proj-name">
                Project name
              </label>
              <input
                id="new-proj-name"
                type="text"
                className="w-full"
                value={request.name}
                onChange={(e) => setRequest((r) => ({ ...r, name: e.target.value }))}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="new-proj-channel">
                Channel / group invite or ID
              </label>
              <input
                id="new-proj-channel"
                type="text"
                className="w-full"
                value={request.channel}
                onChange={(e) => setRequest((r) => ({ ...r, channel: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="new-proj-window">
              Initial message crawl window
            </label>
            <select
              id="new-proj-window"
              className="w-full"
              value={request.window}
              onChange={(e) =>
                setRequest((r) => ({ ...r, window: e.target.value as CrawlRequest['window'] }))
              }
            >
              {WINDOWS.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {confirmRolesFor && !result && <div className="text-muted">Loading participants…</div>}

      {result && (
        <div className="stack">
          <div className="check-item done">
            <span className="check-bullet">✓</span>
            <div>
              <strong>Crawl successful!</strong> {result.messageCount} messages analyzed from{' '}
              {result.channel}.
              <div className="text-sm" style={{ color: 'var(--ink-secondary)', marginTop: 2 }}>
                Please confirm the project roles for the {result.participants.length} detected
                participants before finalizing project setup:
              </div>
            </div>
          </div>
          <div className="stack-sm">
            {result.participants.map(({ member, detectedNote, suggestedRole }) => (
              <div key={member.id} className="participant-row">
                <div className="row" style={{ gap: 10 }}>
                  <Avatar member={member} />
                  <div>
                    <div className="participant-name">
                      {member.fullName}{' '}
                      <span className="text-muted" style={{ fontSize: 11 }}>
                        ({member.handle})
                      </span>
                    </div>
                    <div className="text-muted" style={{ fontSize: 11 }}>
                      Detected: {detectedNote}
                    </div>
                  </div>
                </div>
                <select
                  aria-label={`Role for ${member.fullName}`}
                  value={roles[member.id] ?? suggestedRole}
                  onChange={(e) => setRoles((r) => ({ ...r, [member.id]: e.target.value as Role }))}
                >
                  <option value="manager">Manager (Project lead)</option>
                  <option value="member">Member</option>
                </select>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
