import { db } from '@/services/mock';
import type {
  CrawlRequest,
  CrawlResult,
  DetectedParticipant,
  Member,
  Project,
  ProjectId,
  Role,
} from '@/types';
import { fail, respond } from './client';
import { pushNotification } from './notifications';

const CRAWL_COUNTS: Record<CrawlRequest['window'], number> = { '7d': 148, '24h': 36, all: 412 };

export function listProjects(): Promise<Project[]> {
  return respond(db.projects);
}

export function listMembers(): Promise<Member[]> {
  return respond(db.members);
}

/** Member ids per project. */
export function listProjectMembers(): Promise<Record<ProjectId, string[]>> {
  return respond(db.projectMembers);
}

/** Member roles per project. */
export function listProjectRoles(): Promise<Record<ProjectId, Record<string, Role>>> {
  return respond(db.projectRoles);
}

function participants(): DetectedParticipant[] {
  return db.crawlParticipants.map(({ memberId, note }) => {
    const member = db.members.find((m) => m.id === memberId)!;
    return { member, detectedNote: note, suggestedRole: (member as any).defaultRole ?? 'member' };
  });
}

/** Reads the channel history and lists the people found in it (step 1 of adding a project). */
export function crawlChannel(request: CrawlRequest): Promise<CrawlResult> {
  if (!request.name.trim()) return fail('Enter a project name.');
  return respond({
    messageCount: CRAWL_COUNTS[request.window],
    channel: request.channel.trim() || '#general',
    participants: participants(),
  });
}

/** Detected participants of an existing project, for re-confirming roles after a crawl. */
export function getProjectParticipants(projectId: ProjectId): Promise<CrawlResult> {
  const project = db.projects.find((p) => p.id === projectId);
  if (!project) return fail('Project not found.');
  return respond({ messageCount: 148, channel: project.channel, participants: participants() });
}

export function createProject(
  request: CrawlRequest,
  roles: Record<string, Role>,
): Promise<Project> {
  const id = request.name.trim().replace(/\s+/g, '_');
  if (db.projects.some((p) => p.id === id)) return fail('A project with this name already exists.');
  const project: Project = {
    id,
    name: id,
    shortName: id.split('_')[0].slice(0, 6),
    platform: request.platform,
    channel: request.channel.trim() || '#general',
    description: `Synced from ${request.platform} ${request.channel || '#general'}`,
    purposes: db.projects[0]?.purposes ?? [],
    tone: request.platform === 'Discord' ? 'klein' : 'purple',
  };
  db.projects.push(project);
  db.projectMembers[id] = Object.keys(roles);
  db.projectRoles[id] = roles;
  pushNotification({
    type: 'success',
    title: `Project ${id} added`,
    body: `${request.platform} ${project.channel} is connected with ${Object.keys(roles).length} confirmed members.`,
    action: { kind: 'navigate', label: 'Open dashboard', to: '/dashboard' },
  });
  return respond(project);
}

export function confirmRoles(projectId: ProjectId, roles: Record<string, Role>): Promise<void> {
  db.projectMembers[projectId] = Object.keys(roles);
  db.projectRoles[projectId] = roles;
  db.notifications = db.notifications.filter(
    (n) => !(n.action.kind === 'confirm-roles' && n.action.projectId === projectId),
  );
  return respond(undefined);
}
