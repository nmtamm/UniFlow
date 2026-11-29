// Validation rules for the User record (id, name, password). Shared by the sign-up form, the
// account page and the mock API, so the browser and the "server" give the same messages.

export const NAME_MAX_LENGTH = 50;
export const PASSWORD_MIN_LENGTH = 8;

/** Returns an error message, or null when the name can be saved. */
export function validateName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return 'Enter your name.';
  if (name.length < 2) return 'Your name needs at least 2 characters.';
  if (name.length > NAME_MAX_LENGTH) return `Keep your name under ${NAME_MAX_LENGTH} characters.`;
  return null;
}

export interface PasswordRule {
  id: 'length' | 'case' | 'digit' | 'symbol';
  label: string;
  met: boolean;
}

export function passwordRules(password: string): PasswordRule[] {
  return [
    {
      id: 'length',
      label: `At least ${PASSWORD_MIN_LENGTH} characters (required)`,
      met: password.length >= PASSWORD_MIN_LENGTH,
    },
    {
      id: 'case',
      label: 'Upper and lower case letters',
      met: /[a-z]/.test(password) && /[A-Z]/.test(password),
    },
    { id: 'digit', label: 'A number', met: /\d/.test(password) },
    { id: 'symbol', label: 'A symbol, like ! or #', met: /[^A-Za-z0-9]/.test(password) },
  ];
}

export type PasswordStrength = 0 | 1 | 2 | 3 | 4;

/** 0 = empty, 1 = too short, 2 = weak, 3 = good, 4 = strong. */
export function passwordStrength(password: string): PasswordStrength {
  if (!password) return 0;
  if (password.length < PASSWORD_MIN_LENGTH) return 1;
  const extras = passwordRules(password).filter((r) => r.id !== 'length' && r.met).length;
  const longBonus = password.length >= 12 ? 1 : 0;
  return Math.min(4, 2 + Math.floor((extras + longBonus) / 2)) as PasswordStrength;
}

export const STRENGTH_LABELS: Record<PasswordStrength, string> = {
  0: '',
  1: 'Too short',
  2: 'Weak',
  3: 'Good',
  4: 'Strong',
};

/** Only the length rule is required; the others raise the strength meter. */
export function validateNewPassword(password: string): string | null {
  if (!password) return 'Enter a password.';
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters for your password.`;
  }
  return null;
}

export const AVATAR_PALETTE = [
  '#4361EE',
  '#3A0CA3',
  '#7209B7',
  '#F72585',
  '#4CC9F0',
  '#2EC4B6',
  '#E71D36',
  '#FF9F1C',
] as const;

/** Matches backend `generate_avatar_color(username)` so profile and board avatars use the same color. */
export function avatarColorFor(seed: string): string {
  if (!seed) return AVATAR_PALETTE[0];
  let sum = 0;
  for (const char of seed) {
    sum += char.codePointAt(0) ?? 0;
  }
  return AVATAR_PALETTE[sum % AVATAR_PALETTE.length];
}

/** "Hoang Duc Hung Phat" -> "HP", "Tran Trung Hau" -> "TH": first and last word initials. */
export function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0][0]?.toUpperCase() ?? '?';
  return `${words[0][0]?.toUpperCase() ?? ''}${words[words.length - 1][0]?.toUpperCase() ?? ''}` || '?';
}
