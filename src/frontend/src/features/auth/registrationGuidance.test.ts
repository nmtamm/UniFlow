import { describe, expect, it } from 'vitest';
import {
  commonPasswordWarning,
  registrationErrors,
  registrationGuidance,
  registrationServerField,
  type RegistrationValues,
} from './registrationGuidance';

const valid: RegistrationValues = {
  username: 'Alice',
  fullName: 'Alice Bob',
  password: 'cedar moon velvet river',
  confirmation: 'cedar moon velvet river',
};

describe('registration server error ownership', () => {
  it.each([
    ['This username is already taken.', 'username'],
    ['Username cannot be empty.', 'username'],
    ['Full name cannot be empty.', 'fullName'],
    ['Password cannot be empty.', 'password'],
    ['Password must not exceed 72 UTF-8 bytes.', 'password'],
    ['Password service is unavailable. Please try again later.', null],
    ['Too many registration requests. Please try again later.', null],
    ['Connection lost.', null],
    [undefined, null],
  ])('assigns %s to the relevant field only', (message, field) => {
    expect(registrationServerField(message ?? undefined)).toBe(field);
  });
});

describe('progressive registration guidance', () => {
  it('starts with one requirement and replaces it with one suggestion', () => {
    expect(registrationGuidance('password', { ...valid, password: '' })).toEqual({
      kind: 'required',
      message: 'Use at least 15 characters for your password.',
    });
    expect(registrationGuidance('password', valid)).toEqual({
      kind: 'suggestion',
      message: 'Use a unique passphrase you do not use on other accounts.',
    });
  });

  it('defers incomplete minimum lengths until blur but rewards validity immediately', () => {
    for (const [field, value] of [
      ['username', 'Ali'],
      ['fullName', 'Alice'],
      ['password', 'cedar'],
    ] as const) {
      expect(registrationGuidance(field, { ...valid, [field]: value }).kind).toBe('required');
      expect(registrationGuidance(field, { ...valid, [field]: value }, true).kind).toBe('error');
      expect(registrationGuidance(field, valid, true).kind).toBe('suggestion');
    }
  });

  it.each([
    ['username', 'a@'],
    ['username', 'a'.repeat(25)],
    ['fullName', 'A1'],
    ['fullName', 'A'.repeat(51)],
    ['password', 'bad\t'],
    ['password', '😀'.repeat(19)],
  ] as const)('shows forbidden input and overflows immediately: %s', (field, value) => {
    expect(registrationGuidance(field, { ...valid, [field]: value }).kind).toBe('error');
  });

  it('allows partial confirmation until blur and confirms a match immediately', () => {
    expect(registrationGuidance('confirmation', { ...valid, confirmation: 'cedar' }).kind).toBe(
      'required',
    );
    expect(
      registrationGuidance('confirmation', { ...valid, confirmation: 'cedar' }, true).kind,
    ).toBe('error');
    expect(registrationGuidance('confirmation', { ...valid, confirmation: 'wrong' }).kind).toBe(
      'error',
    );
    expect(registrationGuidance('confirmation', valid).kind).toBe('success');
    expect(
      registrationGuidance('confirmation', {
        ...valid,
        password: 'café long passphrase',
        confirmation: 'café long passphrase'.normalize('NFD'),
      }).kind,
    ).toBe('success');
  });

  it('does not show a pattern suggestion until the required policy passes', () => {
    expect(registrationGuidance('password', { ...valid, password: 'qwerty' }).kind).toBe(
      'required',
    );
    expect(
      registrationGuidance('password', { ...valid, password: 'qwertyqwertyqwerty' }).kind,
    ).toBe('warning');
  });

  it('never turns an optional pattern warning into a submission error', () => {
    const values = { ...valid, password: 'a'.repeat(15), confirmation: 'a'.repeat(15) };
    expect(registrationGuidance('password', values).kind).toBe('warning');
    expect(Object.values(registrationErrors(values))).toEqual([null, null, null, null]);
  });
});

describe('local common-password pattern warnings', () => {
  it.each([
    ['aaaaaaaaaaaaaaa', /repeats/],
    ['abcabcabcabcabc', /repeats/],
    ['abcdefghijklmno', /sequences/],
    ['9876543210-red-moon', /sequences/],
    ['qwerty-red-moon', /Keyboard/],
    ['poiuyt-red-moon', /Keyboard/],
    ['P@ssw0rd-is-easy', /common password phrase/],
    ['welcome home river', /common password phrase/],
    ['Alice-blue-moon-2026', /username/],
  ])('recognizes a common pattern without exposing the password: %s', (password, message) => {
    expect(commonPasswordWarning(password, 'Alice')).toMatch(message);
    expect(commonPasswordWarning(password, 'Alice')).not.toContain(password);
  });

  it('does not treat varied Unicode passphrases as simple patterns', () => {
    expect(commonPasswordWarning('rừng trăng nhung mây', 'Alice')).toBeNull();
    expect(commonPasswordWarning('cedar moon velvet river', 'Alice')).toBeNull();
  });
});
