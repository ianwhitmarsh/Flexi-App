import { SHIFT_ROLES } from '../constants';
import { SEED_MODULES } from '../seed';

/**
 * A module that unlocks a role nobody can post a shift for is a promise the
 * product cannot keep: "take this and you can work as a Bartender", with no
 * Bartender shift able to exist. Catches a new module or a renamed role.
 */
describe('shift roles', () => {
  it('covers every role a training module unlocks', () => {
    const missing = SEED_MODULES.flatMap((m) => m.unlocksRoles).filter(
      (r) => !SHIFT_ROLES.includes(r),
    );
    expect([...new Set(missing)]).toEqual([]);
  });

  it('keeps Other as the last choice', () => {
    expect(SHIFT_ROLES[SHIFT_ROLES.length - 1]).toBe('Other');
  });
});
