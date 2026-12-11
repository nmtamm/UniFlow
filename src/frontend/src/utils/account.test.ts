import { describe, expect, it } from 'vitest';
import fullNameCasesRaw from '@/test/fixtures/full-name-cases.json?raw';
import {
  AVATAR_PALETTE,
  avatarColorFor,
  initialsFor,
  passwordRules,
  passwordStrength,
  validateFullName,
  normalizeFullName,
  validateUsername,
  validateNewPassword,
  normalizePassword,
  passwordBytes,
  passwordCodePoints,
  validatePassword,
} from './account';

describe('validateUsername', () => {
  it.each([undefined, null, '', '   '])('rejects a missing or blank username: %s', (value) => {
    expect(validateUsername(value)).toBe('Username cannot be empty.');
  });

  it('enforces inclusive length limits after trimming', () => {
    expect(validateUsername('abcd')).toBe('Username must be at least 5 characters long.');
    expect(validateUsername('  abcde  ')).toBeNull();
    expect(validateUsername('a'.repeat(24))).toBeNull();
    expect(validateUsername('a'.repeat(25))).toBe('Username must be at most 24 characters long.');
  });

  it.each(['Alice_09-test', '12345', '_____', '-----'])(
    'accepts permitted characters: %s',
    (value) => {
      expect(validateUsername(value)).toBeNull();
    },
  );

  it.each(['alice bob', 'alice.bob', 'alice@bob', 'Nguyễn', 'caféa', '用户名字名', 'abc\nxyz'])(
    'rejects invalid characters: %s',
    (value) => {
      expect(validateUsername(value)).toBe(
        'Username can only contain Latin letters, digits, underscores or dashes.',
      );
    },
  );
});

describe('validateFullName', () => {
  const sharedCases = JSON.parse(fullNameCasesRaw) as Array<{
    case: string;
    name: string;
    valid: boolean;
  }>;
  it.each(sharedCases)('matches the shared Unicode Script fixture: $case', ({ name, valid }) => {
    expect(validateFullName(name) === null).toBe(valid);
  });
  it.each([undefined, null, '', '   '])('requires a full name: %s', (value) => {
    expect(validateFullName(value)).toBe('Full name cannot be empty.');
  });
  it('checks 8–50 code points after NFC normalization and trimming', () => {
    expect(validateFullName('A'.repeat(7))).toMatch(/at least 8/);
    expect(validateFullName('  AAAAAAAA  ')).toBeNull();
    expect(validateFullName('A'.repeat(50))).toBeNull();
    expect(validateFullName('A'.repeat(51))).toMatch(/at most 50/);
    const decomposed = '  Nguyễn Chánh Chương  '.normalize('NFD');
    expect(normalizeFullName(decomposed)).toBe('Nguyễn Chánh Chương');
    expect(validateFullName(decomposed)).toBeNull();
    expect(validateFullName('é'.repeat(50).normalize('NFD'))).toBeNull();
  });
  it.each(["O'Connor", 'Anne-Marie', 'O’Connor', 'Nguyễn Chánh Chương', '  Chanh Chuong  '])(
    'accepts Latin names: %s',
    (value) => {
      expect(validateFullName(value)).toBeNull();
    },
  );
  it.each([
    'Nguyen123',
    'Nguyen@An',
    'Nguyen.An',
    'Nguyen😀An',
    'Nguyen\nAn',
    '\tNguyen An',
    'Nguyen An\n',
    'Nguyen\u0000An',
    'Nguyen\u200bAn',
    'Nguyen\u00a0An',
    'Иван Иванов',
    '王小明王小明王小明',
    '\u0301Nguyen An',
  ])('rejects forbidden characters: %s', (value) => {
    expect(validateFullName(value)).toBe(
      'Full name can only contain Latin letters, spaces, apostrophes or hyphens.',
    );
  });
  it('does not accept punctuation alone as a name', () => {
    expect(validateFullName("---''---")).toBe('Full name must contain at least one Latin letter.');
  });
});

describe('password rules', () => {
  it('requires length without enforcing optional character variety', () => {
    expect(validateNewPassword('')).toBe('Password cannot be empty.');
    expect(validateNewPassword('a'.repeat(14))).toMatch(/at least 15/);
    expect(validateNewPassword('a'.repeat(15))).toBeNull();
    expect(validatePassword('short')).toBeNull();
  });

  it('reports which rules a password meets', () => {
    const met = passwordRules('Abcdefg1').map((r) => [r.id, r.met]);
    expect(met).toEqual([
      ['length', false],
      ['bytes', true],
      ['characters', true],
      ['case', true],
      ['digit', true],
      ['symbol', false],
    ]);
  });

  it('scores strength from empty to strong', () => {
    expect(passwordStrength('')).toBe(0);
    expect(passwordStrength('Ab1!')).toBe(1);
    expect(passwordStrength('a'.repeat(15))).toBe(2);
    expect(passwordStrength('Abcdefg123456789')).toBe(3);
    expect(passwordStrength('Abcdefg123456789!long')).toBe(4);
  });

  it('normalizes NFC, preserves spaces and counts code points', () => {
    const password = '  café password  ';
    expect(normalizePassword(password.normalize('NFD'))).toBe(password);
    expect(passwordCodePoints('😀'.repeat(15))).toBe(15);
    expect(validateNewPassword('😀'.repeat(15))).toBeNull();
    expect(validateNewPassword(' '.repeat(15))).toBeNull();
  });

  it('enforces the UTF-8 byte limit after NFC', () => {
    expect(validateNewPassword('a'.repeat(72))).toBeNull();
    expect(validateNewPassword('a'.repeat(73))).toBe('Password must not exceed 72 UTF-8 bytes.');
    expect(passwordBytes('😀'.repeat(18))).toBe(72);
    expect(validateNewPassword('😀'.repeat(18))).toBeNull();
    expect(validateNewPassword('😀'.repeat(19))).toMatch(/72 UTF-8 bytes/);
    expect(passwordBytes('é'.repeat(36).normalize('NFD'))).toBe(72);
    expect(validateNewPassword('é'.repeat(36).normalize('NFD'))).toBeNull();
  });

  it.each([undefined, null, ''])('rejects a missing password: %s', (value) => {
    expect(validateNewPassword(value)).toBe('Password cannot be empty.');
  });

  it.each(['\n', '\r', '\t', '\u0000', '\u007f', '\u0085', '\u2028', '\u2029', '\ud800'])(
    'rejects controls and invalid Unicode: %s',
    (value) => {
      expect(validateNewPassword(`long password here${value}`)).toBe(
        'Password cannot contain control characters, tabs or line breaks.',
      );
    },
  );

  it('does not treat accented letters or spaces as optional symbols', () => {
    expect(passwordRules('mật khẩu dài ở đây').find((rule) => rule.id === 'symbol')?.met).toBe(
      false,
    );
  });
});

describe('initialsFor', () => {
  it('uses the first and last word initials', () => {
    expect(initialsFor('Hoang Duc Hung Phat')).toBe('HP');
    expect(initialsFor('Tran Trung Hau')).toBe('TH');
    expect(initialsFor('Nguyen Chanh Chuong')).toBe('NC');
    expect(initialsFor('hafo')).toBe('H');
    expect(initialsFor('  ')).toBe('?');
  });
});

describe('avatarColorFor', () => {
  it('hashes the seed into AVATAR_PALETTE identically to backend generate_avatar_color', () => {
    expect(avatarColorFor('')).toBe(AVATAR_PALETTE[0]);
    // sum("dtanh") = 100+116+97+110+104 = 527; 527 % 8 = 7 -> #FF9F1C
    expect(avatarColorFor('dtanh')).toBe('#FF9F1C');
    expect(avatarColorFor('manager')).toBe(avatarColorFor('manager'));
  });
});
