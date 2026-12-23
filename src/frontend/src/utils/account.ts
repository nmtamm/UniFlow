// Validation rules for the User record (id, name, password). Shared by the sign-up form, the
// account page and the mock API, so the browser and the "server" give the same messages.

export const FULL_NAME_MIN_LENGTH = 8;
export const FULL_NAME_MAX_LENGTH = 50;
export const USERNAME_MIN_LENGTH = 5;
export const USERNAME_MAX_LENGTH = 24;
export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_UTF8_BYTES = 72;

export function normalizePassword(password: string): string {
  return password.normalize('NFC');
}

export function passwordCodePoints(password: string): number {
  return Array.from(normalizePassword(password)).length;
}

export function passwordBytes(password: string): number {
  return new TextEncoder().encode(normalizePassword(password)).length;
}

/** Existing passwords do not have to meet the new registration minimum. */
export function validatePassword(password: unknown, isNew = false): string | null {
  if (typeof password !== 'string' || !password) return 'Password cannot be empty.';
  const normalized = normalizePassword(password);
  if (/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(normalized)) {
    return 'Password cannot contain control characters, tabs or line breaks.';
  }
  if (passwordBytes(normalized) > PASSWORD_MAX_UTF8_BYTES) {
    return 'Password must not exceed 72 UTF-8 bytes.';
  }
  if (isNew && passwordCodePoints(normalized) < PASSWORD_MIN_LENGTH) {
    return 'Password must be at least 15 characters long.';
  }
  return null;
}

/** Registration username rules; full names use validateFullName instead. */
export function validateUsername(raw: unknown): string | null {
  const username = typeof raw === 'string' ? raw.trim() : '';
  if (!username) return 'Username cannot be empty.';
  if (username.length < USERNAME_MIN_LENGTH) return 'Username must be at least 5 characters long.';
  if (username.length > USERNAME_MAX_LENGTH) return 'Username must be at most 24 characters long.';
  if (!/^[A-Za-z0-9_-]+$/.test(username)) {
    return 'Username can only contain Latin letters, digits, underscores or dashes.';
  }
  return null;
}

export function normalizeFullName(raw: string): string {
  return raw.normalize('NFC').replace(/^ +| +$/g, '');
}

/** Validate after NFC normalization; do not trim away forbidden tabs/newlines. */
export function validateFullName(raw: unknown): string | null {
  const name = typeof raw === 'string' ? normalizeFullName(raw) : '';
  if (!name.trim()) return 'Full name cannot be empty.';
  let afterLetter = false;
  for (const char of name) {
    if (/\p{Letter}/u.test(char) && /\p{Script=Latin}/u.test(char)) {
      afterLetter = true;
    } else if (afterLetter && /^[\u0300-\u036f]$/u.test(char)) {
      // Preserve combining accents that NFC cannot compose into a Latin letter.
    } else if (" '-’".includes(char)) {
      afterLetter = false;
    } else {
      return 'Full name can only contain Latin letters, spaces, apostrophes or hyphens.';
    }
  }
  if (!/\p{Letter}/u.test(name)) {
    return 'Full name must contain at least one Latin letter.';
  }
  const length = Array.from(name).length;
  if (length < FULL_NAME_MIN_LENGTH) return 'Full name must be at least 8 characters long.';
  if (length > FULL_NAME_MAX_LENGTH) return 'Full name must be at most 50 characters long.';
  return null;
}

export interface PasswordRule {
  id: 'length' | 'bytes' | 'characters' | 'case' | 'digit' | 'symbol';
  required: boolean;
  label: string;
  met: boolean;
}

export function passwordRules(password: string): PasswordRule[] {
  const normalized = normalizePassword(password);
  return [
    {
      id: 'length',
      required: true,
      label: `At least ${PASSWORD_MIN_LENGTH} characters`,
      met: passwordCodePoints(normalized) >= PASSWORD_MIN_LENGTH,
    },
    {
      id: 'bytes',
      required: true,
      label: `No more than ${PASSWORD_MAX_UTF8_BYTES} UTF-8 bytes`,
      met: Boolean(password) && passwordBytes(normalized) <= PASSWORD_MAX_UTF8_BYTES,
    },
    {
      id: 'characters',
      required: true,
      label: 'No control characters, tabs or line breaks',
      met: Boolean(password) && !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(normalized),
    },
    {
      id: 'case',
      required: false,
      label: 'Upper and lower case letters',
      met: /\p{Ll}/u.test(normalized) && /\p{Lu}/u.test(normalized),
    },
    { id: 'digit', required: false, label: 'A number', met: /\p{N}/u.test(normalized) },
    {
      id: 'symbol',
      required: false,
      label: 'A symbol, like ! or #',
      met: /[^\p{L}\p{M}\p{N}\p{C}\s]/u.test(normalized),
    },
  ];
}

export type PasswordStrength = 0 | 1 | 2 | 3 | 4;

/** 0 = empty, 1 = too short, 2 = weak, 3 = good, 4 = strong. */
export function passwordStrength(password: string): PasswordStrength {
  if (!password) return 0;
  if (validateNewPassword(password)) return 1;
  const extras = passwordRules(password).filter((r) => !r.required && r.met).length;
  const longBonus = passwordCodePoints(password) >= 20 ? 1 : 0;
  return Math.min(4, 2 + Math.floor((extras + longBonus) / 2)) as PasswordStrength;
}

export const STRENGTH_LABELS: Record<PasswordStrength, string> = {
  0: '',
  1: 'Too short',
  2: 'Weak',
  3: 'Good',
  4: 'Strong',
};

export function validateNewPassword(password: unknown): string | null {
  return validatePassword(password, true);
}

export const AVATAR_PALETTE = Array.from({ length: 360 }, (_, hue) => "#" + [0, 8, 4].map((n) => { const k = (n + hue / 30) % 12; return Math.round(255 * (0.28 - 0.196 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }).join(""));

/** Matches backend `generate_avatar_color(username)` so profile and board avatars use the same color. */
export function avatarColorFor(seed: string): string {
  if (!seed) return AVATAR_PALETTE[0];
  const hash = Array.from(seed).reduce((value, char) => Math.imul(value ^ (char.codePointAt(0) ?? 0), 16777619), 2166136261);
  const mixed1 = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  const mixed2 = Math.imul(mixed1 ^ (mixed1 >>> 13), 0xc2b2ae35);
  return AVATAR_PALETTE[((mixed2 ^ (mixed2 >>> 16)) >>> 0) % AVATAR_PALETTE.length];
}

/** "Hoang Duc Hung Phat" -> "HP", "Tran Trung Hau" -> "TH": first and last word initials. */
export function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0][0]?.toUpperCase() ?? '?';
  return (
    `${words[0][0]?.toUpperCase() ?? ''}${words[words.length - 1][0]?.toUpperCase() ?? ''}` || '?'
  );
}
