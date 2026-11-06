// Stand-in transport. Every call resolves after a short delay with a copy of the data, so
// callers cannot mutate the store and the UI behaves as it will against a real backend.
// Replace these helpers with fetch calls to import.meta.env.VITE_API_BASE_URL later.

const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 120;

export function respond<T>(value: T, ms: number = LATENCY_MS): Promise<T> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(structuredClone(value)), ms);
  });
}

export class ApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export function fail(message: string): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new ApiError(message)), LATENCY_MS);
  });
}
