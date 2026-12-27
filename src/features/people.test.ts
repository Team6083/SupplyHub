import { describe, expect, it } from 'vitest';
import { personName } from './people';

const person = { username: 'wming', displayName: 'Ming Wang' };

describe('personName', () => {
  it('builds the name from the profile, family name first for CJK', () => {
    expect(personName({ ...person, profile: { given_name: '小明', family_name: '王' } })).toBe('王小明');
  });

  it('uses the nickname when it is preferred', () => {
    expect(personName({ ...person, profile: { given_name: 'Ming', family_name: 'Wang', nickname: 'Mimi', name_preference: 'nickname' } })).toBe('Mimi');
  });

  it('falls back to the display name without a profile or a name in it, then to the username', () => {
    expect(personName(person)).toBe('Ming Wang');
    expect(personName({ ...person, profile: { name_order_preference: 'family_given' } })).toBe('Ming Wang');
    expect(personName({ ...person, displayName: '' })).toBe('wming');
  });
});
