import {
  normalizeFullName,
  normalizePassword,
  validateFullName,
  validateNewPassword,
  validatePassword,
  validateUsername,
} from '@/utils/account';

export type RegistrationField = 'username' | 'fullName' | 'password' | 'confirmation';
export interface RegistrationValues {
  username: string;
  fullName: string;
  password: string;
  confirmation: string;
}
export interface FieldGuidance {
  kind: 'required' | 'suggestion' | 'success' | 'warning' | 'error';
  message: string;
}

/** Only field validation belongs on an input; service/rate/network errors stay on the form. */
export function registrationServerField(message?: string): RegistrationField | null {
  if (message === 'This username is already taken.' || message?.startsWith('Username '))
    return 'username';
  if (message?.startsWith('Full name ')) return 'fullName';
  if (message?.startsWith('Password must') || message?.startsWith('Password cannot'))
    return 'password';
  return null;
}

/** Local heuristics only: advisory, not a breach lookup or a strength guarantee. */
export function commonPasswordWarning(password: string, username = ''): string | null {
  const normalized = normalizePassword(password).toLowerCase();
  const chars = Array.from(normalized);
  if (chars.length < 5) return null;
  for (let size = 1; size <= Math.floor(chars.length / 3); size++) {
    if (chars.every((char, index) => char === chars[index % size])) {
      return 'This password repeats the same pattern. Try several unrelated words.';
    }
  }
  const folded = normalized.normalize('NFD').replace(/\p{M}/gu, '');
  const identity = username.trim().toLowerCase();
  if (identity.length >= 5 && folded.includes(identity)) {
    return 'Avoid including your username in your password.';
  }
  const substituted = folded.replace(
    /[@013457$]/g,
    (char) =>
      ({
        '@': 'a',
        '0': 'o',
        '1': 'i',
        '3': 'e',
        '4': 'a',
        '5': 's',
        '7': 't',
        $: 's',
      })[char] ?? char,
  );
  if (
    ['password', 'letmein', 'welcome', 'iloveyou', 'changeme', 'uniflow'].some((word) =>
      substituted.includes(word),
    )
  ) {
    return 'This contains a common password phrase. Try a less predictable combination of words.';
  }
  const sequences = ['0123456789', 'abcdefghijklmnopqrstuvwxyz'];
  for (const sequence of sequences) {
    for (const direction of [sequence, Array.from(sequence).reverse().join('')]) {
      for (let start = 0; start <= direction.length - 5; start++) {
        if (folded.includes(direction.slice(start, start + 5))) {
          return 'Avoid predictable sequences such as consecutive letters or numbers.';
        }
      }
    }
  }
  for (const row of ['qwertyuiop', 'asdfghjkl', 'zxcvbnm']) {
    for (const direction of [row, Array.from(row).reverse().join('')]) {
      for (let start = 0; start <= direction.length - 5; start++) {
        if (folded.includes(direction.slice(start, start + 5))) {
          return 'Keyboard patterns are easy to guess. Try unrelated words instead.';
        }
      }
    }
  }
  return null;
}

export function registrationErrors(
  values: RegistrationValues,
): Record<RegistrationField, string | null> {
  return {
    username: validateUsername(values.username),
    fullName: validateFullName(values.fullName),
    password: validateNewPassword(values.password),
    confirmation: !values.confirmation
      ? 'Enter your password again.'
      : normalizePassword(values.password) !== normalizePassword(values.confirmation)
        ? 'Passwords do not match.'
        : null,
  };
}

export function passwordGuidance(password: string, username: string, touched = false): FieldGuidance {
  const error = validateNewPassword(password);
  // A partial password is still in progress; forbidden input is already invalid.
  if (error && (touched || (password && validatePassword(password))))
    return { kind: 'error', message: error };
  if (error) return { kind: 'required', message: 'Use at least 15 characters for your password.' };
  const warning = commonPasswordWarning(password, username);
  if (warning) return { kind: 'warning', message: warning };
  return {
    kind: 'suggestion',
    message: 'Use a unique passphrase you do not use on other accounts.',
  };
}

export function registrationGuidance(
  field: RegistrationField,
  values: RegistrationValues,
  touched = false,
): FieldGuidance {
  if (field === 'password') return passwordGuidance(values.password, values.username, touched);
  const errors = registrationErrors(values);
  if (field === 'username') {
    const username = values.username.trim();
    const invalidCharacters = username && !/^[A-Za-z0-9_-]+$/.test(username);
    if (invalidCharacters)
      return {
        kind: 'error',
        message: 'Username can only contain Latin letters, digits, underscores or dashes.',
      };
    if (errors.username && (touched || username.length > 24))
      return { kind: 'error', message: errors.username };
    if (errors.username)
      return { kind: 'required', message: 'Use 5–24 characters for your username.' };
    return {
      kind: 'suggestion',
      message: 'Usernames are case-sensitive: Alice and alice are different.',
    };
  }
  if (field === 'fullName') {
    const name = normalizeFullName(values.fullName);
    const immediate =
      errors.fullName?.includes('can only contain') ||
      Array.from(name).length > 50 ||
      (Array.from(name).length >= 8 && errors.fullName?.includes('at least one Latin letter'));
    if (errors.fullName && (touched || immediate))
      return { kind: 'error', message: errors.fullName };
    if (errors.fullName)
      return { kind: 'required', message: 'Use 8–50 characters for your full name.' };
    return { kind: 'suggestion', message: 'Use the name you want your team to see.' };
  }
  const password = normalizePassword(values.password);
  const confirmation = normalizePassword(values.confirmation);
  const impossibleMatch = confirmation && !password.startsWith(confirmation);
  if (errors.confirmation && (touched || impossibleMatch))
    return { kind: 'error', message: errors.confirmation };
  if (errors.confirmation)
    return { kind: 'required', message: 'Enter your password again to confirm it.' };
  return { kind: 'success', message: 'Passwords match.' };
}
