import { useSessionStore } from '@/stores/sessionStore';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const backendUrl = (BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
export const apiRoot = backendUrl.endsWith('/api') ? backendUrl : `${backendUrl}/api`;

export function sessionConfig() {
  const token = useSessionStore.getState().session?.token ?? localStorage.getItem('auth_token');
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  return { headers };
}

export class ApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const { headers: sessionHeaders } = sessionConfig();

  const headers = new Headers({ 'Content-Type': 'application/json', ...sessionHeaders });
  new Headers(options.headers).forEach((value, key) => headers.set(key, value));

  try {
    const url =
      endpoint.startsWith('/api/') && BASE_URL
        ? `${apiRoot}${endpoint.slice(4)}`
        : `${BASE_URL}${endpoint}`;
    const response = await fetch(url, {
      ...options,
      headers,
    });
    if (!response.ok) {
      let errorMsg = `HTTP Error ${response.status}: ${response.statusText}`;
      try {
        const errorData = await response.json();
        errorMsg = errorData.detail || errorData.message || errorMsg;
      } catch {
        // Response không có body JSON thì giữ nguyên errorMsg
      }
      throw new ApiError(errorMsg, response.status);
    }
    // Nếu là mã 204 (No Content - xóa thành công không trả dữ liệu)
    if (response.status === 204) {
      return {} as T;
    }
    // Trả về dữ liệu JSON dạng Javascript Object
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // Bắt lỗi rớt mạng hoặc backend chưa bật
    throw new ApiError((error as Error).message || 'Cannot connect to server.');
  }
}

export function respond<T>(value: T, ms: number = 0): Promise<T> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(structuredClone(value)), ms);
  });
}

export function fail(message: string): Promise<never> {
  return Promise.reject(new ApiError(message));
}
