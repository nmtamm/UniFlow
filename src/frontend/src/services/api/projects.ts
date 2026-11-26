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
import { apiRoot as API_URL, fail, respond } from './client';
import axios from 'axios';
import type { ProjectMember, Tone } from '@/types';

const TONES: Tone[] = ['klein', 'purple', 'green', 'amber', 'red', 'ink', 'ghost'];

function getRandomTone(): Tone {
  const randomIndex = Math.floor(Math.random() * TONES.length);
  return TONES[randomIndex];
}



const CRAWL_COUNTS: Record<CrawlRequest['window'], number> = { '7d': 148, '24h': 36, all: 412 };

export async function listProjects(user_id: number): Promise<Project[]> {
  const response = await axios.get(`${API_URL}/${user_id}/projects`);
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
  return respond(refined_projects);
}

export async function listMembers(user_id: number, project_id: number): Promise<Member[]> {
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/members`);
  const refined_members = response.data.map((member: {
    user_id: number; username: string; fullname: string | null;
  }) => {
    const name = member.fullname || member.username;
    const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
    const colors = ['#183153', '#4361ee', '#7c3aed', '#077c71', '#9b4a0b'];
    return {
      id: member.user_id,
      name: member.username,
      fullName: name,
      initials: initials || '?',
      avatarColor: colors[member.user_id % colors.length],
    };
  });
  return refined_members;
}

/** Member ids per project. */
export async function listProjectMembers(user_id: number, project_id: number): Promise<any> {
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/member-ids`);
  return response.data;
}

/** Member roles per project. */
export async function getProjectRole(user_id: number, project_id: number): Promise<any> {
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/role`);
  return response.data;
}

function participants(): DetectedParticipant[] {
  return [];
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

export async function discordLogin(user_id: number): Promise<string | undefined> {
  try {
    const response = await axios.post(`${API_URL}/discord/login`, {
      user_id: user_id,
    });
    return response.data.url;
  } catch (error) {
    console.error('Discord login error:', error);
    return undefined;
  }
}

export async function discordServers(user_id: number): Promise<any> {
  try {
    const response = await axios.get(`${API_URL}/discord/servers`, { params: { user_id: user_id } });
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
    return response.data.url
  }
  return undefined;
}

export async function discordMembers(type: string, serverId: string): Promise<any> {
  if (type === 'discord') {
    const response = await axios.get(`${API_URL}/discord/servers/${serverId}/members`);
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
  if (!response.data.success) {
    return fail(response.data.message || 'Failed to add project.');
  }
}

export async function getRoles(): Promise<any> {
  try {
    const response = await axios.get(`${API_URL}/roles`);
    return respond(response.data.roles);
  }
  catch (error) {
    console.error('getRoles error:', error);
    return fail('Failed to retrieve roles.');
  }
}

export async function addTelegramBot(user_id: number): Promise<any> {
  try {
    const response = await axios.post(`${API_URL}/telegram/addbot`, { id: user_id });
    return response.data.url;
  } catch (error) {
    console.error('addTelegramBot error:', error);
    return undefined;
  }
}

export async function telegramGroup(botToken: string): Promise<any> {
  try {
    const response = await axios.get(`${API_URL}/telegram/members`, {
      params: { payload: botToken }
    });
    return response.data.group;
  } catch (error) {
    console.error('group error:', error);
    return undefined;
  }
}

export async function clearTempDiscordServers(user_id: number): Promise<any> {
  try {
    const response = await axios.delete(`${API_URL}/discord/servers`, { params: { user_id: user_id } });
    return response.data;
  } catch (error) {
    console.error('clearTempDiscordServers error:', error);
    return undefined;
  }
}

export async function clearTempTelegramGroups(chat_id: string): Promise<any> {
  try {
    const response = await axios.delete(`${API_URL}/telegram/messages`, { params: { chat_id: chat_id } });
    return response.data;
  } catch (error) {
    console.error('clearTempTelegramGroups error:', error);
    return undefined;
  }
}

export async function checkProjectExistence(user_id: number, server_id: string): Promise<any> {
  try {
    const response = await axios.get(`${API_URL}/${user_id}/projects/check-existence`, { params: { server_id: server_id } });
    console.log('checkProjectExistence response:', response.data);
    return response.data.exists;
  } catch (error) {
    console.error('checkProjectExistence error:', error);
    return undefined;
  }
}