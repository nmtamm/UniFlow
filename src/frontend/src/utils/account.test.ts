import { describe, expect, it } from 'vitest';
import {
  initialsFor,
  passwordRules,
  passwordStrength,
  validateName,
  validateNewPassword,
} from './account';

describe('validateName', () => {
  it('requires a non-blank name of 2 to 50 characters', () => {
    expect(validateName('   ')).toBe('Enter your name.');
    expect(validateName('A')).toMatch(/at least 2/);
    expect(validateName('x'.repeat(51))).toMatch(/under 50/);
    expect(validateName('  Chanh Chuong  ')).toBeNull();
  });
});

describe('password rules', () => {
  it('only requires the minimum length', () => {
    expect(validateNewPassword('')).toBe('Enter a password.');
    expect(validateNewPassword('short')).toMatch(/at least 8/);
    expect(validateNewPassword('lowercaseonly')).toBeNull();
  });

  it('reports which rules a password meets', () => {
    const met = passwordRules('Abcdefg1').map((r) => [r.id, r.met]);
    expect(met).toEqual([
      ['length', true],
      ['case', true],
      ['digit', true],
      ['symbol', false],
    ]);
  });

  it('scores strength from empty to strong', () => {
    expect(passwordStrength('')).toBe(0);
    expect(passwordStrength('Ab1!')).toBe(1);
    expect(passwordStrength('abcdefgh')).toBe(2);
    expect(passwordStrength('Abcdefg1')).toBe(3);
    expect(passwordStrength('Abcdefg1!xyz')).toBe(4);
  });
});

describe('initialsFor', () => {
  it('uses the last two words', () => {
    expect(initialsFor('Nguyen Chanh Chuong')).toBe('CC');
    expect(initialsFor('hafo')).toBe('H');
    expect(initialsFor('  ')).toBe('?');
  });
});
