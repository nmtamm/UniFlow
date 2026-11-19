import { db } from '@/services/mock';
import type {
  CrawlRequest,
  CrawlResult,
  DetectedParticipant,
  Member,
  Project,
  ProjectId,
} from '@/types';
import { fail, respond } from './client';
import axios from 'axios';
import type { ProjectMember, Tone } from '@/types';

const TONES: Tone[] = ['klein', 'purple', 'green', 'amber', 'red', 'ink', 'ghost'];

function getRandomTone(): Tone {
  const randomIndex = Math.floor(Math.random() * TONES.length);
  return TONES[randomIndex];
}

const API_URL = 'http://localhost:8000/api';

const CRAWL_COUNTS: Record<CrawlRequest['window'], number> = { '7d': 148, '24h': 36, all: 412 };

export async function listProjects(user_id?: number): Promise<Project[]> {
  try {
    const id = user_id ?? 1;
    const response = await axios.get(`${API_URL}/${id}/projects`);
    console.log('listProjects response:', response.data);
    const refined_projects = response.data.map((project: any) => ({
      id: project.id,
      name: project.name,
      shortName: project.name,
      platform: project.platform,
      channel: "",
      description: "",
      purposes: project.purposes || [],
      tone: getRandomTone(), // Choose a random tone or set a default value
    }));
    return refined_projects;
  } catch (err) {
    console.warn('Backend unavailable, falling back to mock projects');
    return respond(db.projects);
  }
}

export function listMembers(): Promise<Member[]> {
  return respond(db.members);
}

/** Member ids per project. */
export function listProjectMembers(): Promise<Record<ProjectId, string[]>> {
  return respond(db.projectMembers);
}

/** Member roles per project. */
export async function listProjectRoles(user_id?: number, project_id?: number): Promise<any> {
  if (user_id !== undefined && project_id !== undefined) {
    try {
      const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/role`);
      console.log('listProjectRoles response:', response.data);
      return response.data;
    } catch (err) {
      return 'manager';
    }
  }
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

export async function discordLogin(user_id: string): Promise<string | undefined> {
  try {
    const response = await axios.post(`${API_URL}/discord/login`, {
      user_id: user_id,
    });
    console.log('discordLogin response:', response.data);
    console.log('Discord URL:', response.data.url);

    return response.data.url;
  } catch (error) {
    console.error('Discord login error:', error);
    return undefined;
  }
}

export async function discordServers(user_id: string): Promise<any> {
  try {
    const response = await axios.get(`${API_URL}/discord/servers`, { params: { user_id: user_id } });
    console.log('discordServers response:', response.data);
    return response.data.servers;
  }
  catch (error) {
    console.error('discordServers error:', error);
    return undefined;
  }
}

export async function addDiscordBot(type: string, serverId: string): Promise<any> {
  if (type === 'discord') {
    const response = await axios.post(`${API_URL}/discord/servers/${serverId}`);
    console.log('discordMembers response:', response.data);
    return response.data.url
  }
  return undefined;
}

export async function discordMembers(type: string, serverId: string): Promise<any> {
  if (type === 'discord') {
    console.log('Fetching members for server:', serverId);
    const response = await axios.get(`${API_URL}/discord/servers/${serverId}/members`);
    console.log('discordMembers response:', response.data);
    return response.data.members;
  }
}
export async function queryUsername(username: string): Promise<any> {
  try {
    const response = await axios.post(
      `${API_URL}/query-username`,
      null, // body
      {
        params: {
          query: username,
        }
      }
    );
    console.log('queryUsername response:', response.data);
    return response.data;
  }
  catch (error) {
    console.error('queryUsername error:', error);
    return undefined;
  }
}

export async function addProject(
  server_id: string,
  name: string,
  platform: string,
  members: ProjectMember[]
): Promise<any> {
  try {
    const response = await axios.post(
      `${API_URL}/add-project`,
      { members },
      {
        params: {
          name,
          server_id,
          platform,
        },
      }
    );

    console.log('addProject response:', response.data);
    return response.data;
  } catch (error) {
    console.error('addProject error:', error);
    return undefined;
  }
}

export async function getRoles(): Promise<any> {
  try {
    const response = await axios.get(`${API_URL}/roles`);
    console.log('getRoles response:', response.data);
    return respond(response.data.roles);
  }
  catch (error) {
    console.error('getRoles error:', error);
    return fail('Failed to retrieve roles.');
  }
}

export async function addTelegramBot(user_id: string): Promise<any> {
  try {
    const response = await axios.post(`${API_URL}/telegram/addbot`, { id: user_id });
    console.log('addTelegramBot response:', response.data);
    return response.data.url;
  } catch (error) {
    console.error('addTelegramBot error:', error);
    return undefined;
  }
}

export async function telegramGroup(botToken: string): Promise<any> {
  try {
    console.log('Fetching Telegram group with bot token:', botToken);
    const response = await axios.get(`${API_URL}/telegram/members`, {
      params: { payload: botToken }
    });
    console.log('group response:', response.data);
    return response.data.group;
  } catch (error) {
    console.error('group error:', error);
    return undefined;
  }
}

export async function clearTempDiscordServers(user_id: string): Promise<any> {
  try {
    const response = await axios.delete(`${API_URL}/discord/servers`, { params: { user_id: user_id } });
    console.log('clearTempDiscordServers response:', response.data);
    return response.data;
  } catch (error) {
    console.error('clearTempDiscordServers error:', error);
    return undefined;
  }
}

export async function clearTempTelegramGroups(chat_id: string): Promise<any> {
  try {
    const response = await axios.delete(`${API_URL}/telegram/messages`, { params: { chat_id: chat_id } });
    console.log('clearTempTelegramGroups response:', response.data);
    return response.data;
  } catch (error) {
    console.error('clearTempTelegramGroups error:', error);
    return undefined;
  }
}