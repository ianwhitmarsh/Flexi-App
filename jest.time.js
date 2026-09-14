/* eslint-env jest */
/**
 * Pin the clock for every suite.
 *
 * Fixtures across these tests hardcode shift dates like `2026-08-01`, which
 * were in the future when written. Real time moved past them, so
 * `hasShiftEnded` began rejecting them and 44 assertions started failing on
 * `main` without a line of source changing. A test that passes in July and
 * fails in September is not testing what it claims to.
 *
 * Only `Date` is faked. Every timer is left real, so promises, async/await and
 * anything scheduled still behave normally — faking those would hang the
 * suites that await backend calls.
 *
 * The date is the one the fixtures were written against. Moving it forward
 * will expire them again; fixtures that care about "now" should compute from
 * it rather than hardcoding.
 */
const FROZEN_NOW = new Date('2026-07-27T12:00:00.000Z');

beforeAll(() => {
  jest.useFakeTimers({
    now: FROZEN_NOW,
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
});

afterAll(() => {
  jest.useRealTimers();
});
