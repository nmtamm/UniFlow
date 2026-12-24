import { create } from 'zustand';
import type { Project, ProjectScope } from '@/types';

const NAV_CACHE_KEY = 'uniflow.navCache';

export interface NavCacheEntry {
  userId: number;
  scope: ProjectScope | null;
  projects: Project[];
  rolesByProject: Record<number, string>;
}

function readRawNavCache(): NavCacheEntry | null {
  try {
    const raw = sessionStorage.getItem(NAV_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NavCacheEntry>;
    if (!parsed || typeof parsed.userId !== 'number') return null;
    return {
      userId: parsed.userId,
      scope: parsed.scope ?? null,
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      rolesByProject:
        parsed.rolesByProject && typeof parsed.rolesByProject === 'object'
          ? parsed.rolesByProject
          : {},
    };
  } catch {
    return null;
  }
}

export function readNavCache(userId: number): NavCacheEntry | null {
  const entry = readRawNavCache();
  return entry && entry.userId === userId ? entry : null;
}

export function writeNavCache(
  userId: number,
  patch: Partial<Omit<NavCacheEntry, 'userId'>>,
) {
  if (!userId || Number.isNaN(userId)) return;
  try {
    const prev = readNavCache(userId);
    const next: NavCacheEntry = {
      userId,
      scope: patch.scope !== undefined ? patch.scope : (prev?.scope ?? null),
      projects: patch.projects !== undefined ? patch.projects : (prev?.projects ?? []),
      rolesByProject: patch.rolesByProject
        ? { ...(prev?.rolesByProject ?? {}), ...patch.rolesByProject }
        : (prev?.rolesByProject ?? {}),
    };
    sessionStorage.setItem(NAV_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable in private mode
  }
}

export function clearNavCache() {
  try {
    sessionStorage.removeItem(NAV_CACHE_KEY);
  } catch {
    // Storage can be unavailable in private mode
  }
}

export interface ProjectScopeState {
  chosenScope: ProjectScope | null;
  setScope: (scope: ProjectScope) => void;
  resetScope: () => void;
}

export const useProjectScopeStore = create<ProjectScopeState>((set) => ({
  chosenScope: readRawNavCache()?.scope ?? null,
  setScope: (scope) => {
    const existing = readRawNavCache();
    if (existing) {
      writeNavCache(existing.userId, { scope });
    }
    set({ chosenScope: scope });
  },
  resetScope: () => {
    clearNavCache();
    set({ chosenScope: null });
  },
}));
