import { avatarColorFor, initialsFor } from '@/utils/account';
import type {
  Member,
  Project,
} from '@/types';
import { apiRoot as API_URL, fail, respond, sessionConfig } from './client';
import axios from 'axios';
import type { ProjectMember, Server, Tone, SocialAccount, BackendRole } from '@/types';

const TONES: Tone[] = ['klein', 'purple', 'green', 'amber', 'red', 'ink', 'ghost'];

function getRandomTone(): Tone {
  const randomIndex = Math.floor(Math.random() * TONES.length);
  return TONES[randomIndex];
}




export async function listProjects(user_id: number): Promise<Project[]> {
  const response = await axios.get(`${API_URL}/${user_id}/projects`);
  const refined_projects = response.data.map((project: Pick<Project, "id" | "name" | "platform">) => ({
    id: project.id,
    name: project.name,
    shortName: project.name,
    platform: project.platform,
    channel: "",
    description: "",
    purposes: [],
    tone: getRandomTone(), // Choose a random tone or set a default value
  }));
  return respond(refined_projects);
}

export async function listMembers(user_id: number, project_id: number): Promise<Member[]> {
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/members`);
  const refined_members = response.data.map((member: {
    user_id: number; username: string; fullname: string | null; role?: string | null;
  }) => {
    const name = member.fullname || member.username;
    return {
      id: member.user_id,
      name: member.username,
      fullName: name,
      initials: initialsFor(name),
      avatarColor: avatarColorFor(member.username),
      ...(member.role ? { role: member.role } : {}),
    };
  });
  return refined_members;
}

/** Member ids per project. */
export async function listProjectMembers(user_id: number, project_id: number): Promise<number[]> {
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/member-ids`);
  return response.data;
}

/** Member roles per project. */
export async function getProjectRole(user_id: number, project_id: number): Promise<string | { role: string }> {
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/role`);
  return response.data;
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

export async function discordServers(user_id: number): Promise<Server[] | undefined> {
  try {
    const response = await axios.get(`${API_URL}/discord/servers`, { params: { user_id: user_id } });
    const servers: Server[] = response.data.servers;
    // Every Discord sign-in stores the whole list again, so an unfinished attempt leaves copies.
    return [...new Map(servers.map((server) => [server.id, server])).values()];
  }
  catch (error) {
    console.error('discordServers error:', error);
    return undefined;
  }
}

export async function addDiscordBot(type: string, serverId: string): Promise<string | undefined> {
  if (type === 'discord') {
    const response = await axios.post(`${API_URL}/discord/servers/${serverId}`);
    return response.data.url
  }
  return undefined;
}

export async function discordMembers(type: string, serverId: string): Promise<SocialAccount[] | undefined> {
  if (type === 'discord') {
    const response = await axios.get(`${API_URL}/discord/servers/${serverId}/members`);
    return response.data.members;
  }
}
export async function queryUsername(username: string): Promise<{ usernames?: string[] } | string[] | undefined> {
  try {
    const response = await axios.post(
      `${API_URL}/users/autocomplete`,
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
  members: ProjectMember[],
  user_id: number
): Promise<void> {
  const response = await axios.post<{ success: boolean; message?: string }>(
    `${API_URL}/${user_id}/projects`,
    { members },
    {
      ...sessionConfig(),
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

export async function getRoles(): Promise<BackendRole[]> {
  try {
    const response = await axios.get(`${API_URL}/roles`);
    return respond(response.data.roles);
  }
  catch (error) {
    console.error('getRoles error:', error);
    return fail('Failed to retrieve roles.');
  }
}

export async function addTelegramBot(user_id: number): Promise<string | undefined> {
  try {
    const response = await axios.post(`${API_URL}/telegram/add-bot`, { id: user_id });
    return response.data.url;
  } catch (error) {
    console.error('addTelegramBot error:', error);
    return undefined;
  }
}

export async function telegramGroup(botToken: string): Promise<{ chat_id: string; chat_name?: string; members?: SocialAccount[] } | null | undefined> {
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

export async function clearTempDiscordServers(user_id: number): Promise<unknown> {
  try {
    const response = await axios.delete(`${API_URL}/discord/servers`, { params: { user_id: user_id } });
    return response.data;
  } catch (error) {
    console.error('clearTempDiscordServers error:', error);
    return undefined;
  }
}

export async function clearTempTelegramGroups(chat_id: string): Promise<unknown> {
  try {
    const response = await axios.delete(`${API_URL}/telegram/messages`, { params: { chat_id: chat_id } });
    return response.data;
  } catch (error) {
    console.error('clearTempTelegramGroups error:', error);
    return undefined;
  }
}

export async function checkProjectExistence(user_id: number, server_id: string): Promise<boolean | undefined> {
  try {
    const response = await axios.get(`${API_URL}/${user_id}/projects/check-existence`, { params: { server_id: server_id } });
    console.log('checkProjectExistence response:', response.data);
    return response.data.exists;
  } catch (error) {
    console.error('checkProjectExistence error:', error);
    return undefined;
  }
}