import axios, {
  AxiosError,
  AxiosHeaders,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { createDemoBackend, demoBody, type DemoBackend, type DemoResponse } from './backend';

/**
 * Routes the app's `/api/...` traffic to the in-memory demo backend instead of a
 * server. The standalone UI prototype is a single HTML file with no backend to
 * call, so it installs this and runs the real screens against sample data.
 *
 * Both transports the api layer uses are covered: axios through a custom
 * adapter, and `window.fetch` through a wrapper that leaves every other request
 * to the original implementation.
 */

/** Everything the demo backend needs, pulled out of whatever the caller sent. */
function demoRequest(method: string, url: string, body: unknown) {
  const { pathname } = new URL(url, 'http://demo.uniflow.local');
  return {
    method: method.toUpperCase(),
    path: pathname,
    json: async () => {
      if (typeof body === 'string') return demoBody(body);
      if (body == null) return demoBody('');
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        return Object.fromEntries(body.entries());
      }
      return demoBody(JSON.stringify(body));
    },
  };
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function installAxios(backend: DemoBackend) {
  axios.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const url = `${config.baseURL ?? ''}${config.url ?? ''}`;
    const headers = AxiosHeaders.from(config.headers as never);
    const contentType = asString(headers.get('Content-Type'));
    const { status, body } = await backend.handle({
      ...demoRequest(config.method ?? 'get', url, config.data),
      headers: {
        authorization: asString(headers.get('Authorization')),
        'content-type':
          contentType ??
          (typeof FormData !== 'undefined' && config.data instanceof FormData
            ? 'multipart/form-data'
            : undefined),
      },
    });
    const response: AxiosResponse = {
      data: body,
      status,
      statusText: String(status),
      headers: new AxiosHeaders({ 'content-type': 'application/json' }),
      config,
      request: {},
    };
    const accepts = config.validateStatus ?? ((code: number) => code >= 200 && code < 300);
    if (accepts(status)) return response;
    throw new AxiosError(
      `Request failed with status code ${status}`,
      status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      config,
      {},
      response,
    );
  };
}

function installFetch(backend: DemoBackend) {
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { pathname } = new URL(url, 'http://demo.uniflow.local');
    if (!pathname.startsWith('/api/')) return original(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {}));
    const { status, body }: DemoResponse = await backend.handle({
      ...demoRequest(
        init?.method ?? (input instanceof Request ? input.method : 'GET'),
        url,
        init?.body ?? null,
      ),
      headers: {
        authorization: headers.get('authorization') ?? undefined,
        'content-type': headers.get('content-type') ?? undefined,
      },
    });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

let installed: DemoBackend | undefined;

/** Installs the demo transports once and returns the backend they answer from. */
export function installDemoBackend(): DemoBackend {
  if (installed) return installed;
  installed = createDemoBackend();
  installAxios(installed);
  if (typeof window !== 'undefined') installFetch(installed);
  return installed;
}

/** True when this build should run on the demo backend rather than a server. */
export function demoBackendEnabled(): boolean {
  return import.meta.env.VITE_DEMO_BACKEND === 'true';
}
