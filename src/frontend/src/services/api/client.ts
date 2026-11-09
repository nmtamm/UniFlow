// Stand-in transport. Every call resolves after a short delay with a copy of the data, so
// callers cannot mutate the store and the UI behaves as it will against a real backend.
// Replace these helpers with fetch calls to import.meta.env.VITE_API_BASE_URL later.

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export class ApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('auth_token');

  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  try {
    const response = await fetch(`${BASE_URL}${endpoint}`, {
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
