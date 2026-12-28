// An isolated in-memory HTTP transport for unit/component tests only.
import axios, { AxiosError, AxiosHeaders, type AxiosAdapter } from 'axios';
import * as settings from '@/test/fixtures/projectSettings.mock';
import * as keys from '@/test/fixtures/projectApiKey.mock';
import type { Project } from '@/types';

const original = axios.defaults.adapter;

export function restoreSettingsTransport() {
  axios.defaults.adapter = original;
}

export function installSettingsTransport(projects: Project[] = []) {
  const transport: AxiosAdapter = async (config) => {
    const url = new URL(config.url ?? '', 'http://localhost');
    const method = config.method?.toLowerCase();
    const parsed = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
    const match = url.pathname.match(/\/api\/\d+\/projects\/(\d+)(?:\/(.*))?$/);
    const response = (data: unknown, status = 200) => ({
      data, status, statusText: String(status), headers: new AxiosHeaders(), config,
    });
    if (url.pathname.endsWith('/api/ai-keys/validate') && method === 'post') {
      return response(await keys.mockValidateApiKey(parsed.api_key));
    }
    if (url.pathname.endsWith('/api/users/autocomplete') && method === 'post') {
      return response(await settings.mockSearchUsernames(config.params?.query ?? ''));
    }
    if (match) {
      const project = Number(match[1]);
      const route = match[2] ?? '';
      if (route === 'settings' && method === 'get') {
        return response(await settings.mockGetProjectSettings(project, projects.find(({ id }) => id === project)));
      }
      if (route === 'settings' && method === 'patch') return response(await settings.mockPatchProjectSettings(project, parsed));
      if (route === 'members' && method === 'get') return response(await settings.mockListProjectMembers(project));
      if (route === 'platform-members' && method === 'get') return response(settings.mockListPlatformMembers(project));
      if (route === 'invitations' && method === 'get') return response(settings.mockListPendingInvitations(project));
      if (route === 'members' && method === 'post') return response(await settings.mockAddProjectMembers(project, parsed.members.map((m: { username: string; messaging_account_id: string }) => ({ username: m.username, messagingAccountId: m.messaging_account_id }))));
      if (route.startsWith('members/') && method === 'delete') return response(await settings.mockRemoveProjectMember(project, Number(route.split('/')[1])), 204);
      if (!route && method === 'delete') return response(await settings.mockDeleteProject(project), 204);
      if (route === 'ai-keys' && method === 'get') return response(await keys.mockListProjectApiKeys(project));
      if (route === 'ai-keys' && method === 'post') return response(await keys.mockAddProjectApiKey(project, parsed.api_key));
      if (route.startsWith('ai-keys/') && method === 'delete') return response(await keys.mockRemoveProjectApiKey(project, Number(route.split('/')[1])), 204);
    }
    // Never fall through to a real network from a unit test.
    throw new AxiosError('Unexpected test request: ' + method + ' ' + url.pathname, AxiosError.ERR_BAD_REQUEST, config);
  };
  axios.defaults.adapter = transport;
}
