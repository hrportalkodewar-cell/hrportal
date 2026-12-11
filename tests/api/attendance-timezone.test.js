import { afterEach, describe, expect, it } from 'vitest';
import { organizationDateTime } from '../../server/src/utils.js';

const originalTimeZone = process.env.APP_TIME_ZONE;

afterEach(() => {
  if (originalTimeZone === undefined) delete process.env.APP_TIME_ZONE;
  else process.env.APP_TIME_ZONE = originalTimeZone;
});

describe('organization attendance timezone', () => {
  it('formats instants in the configured organization timezone', () => {
    process.env.APP_TIME_ZONE = 'Asia/Kolkata';

    expect(organizationDateTime(new Date('2026-12-11T06:24:00.000Z'))).toEqual({
      date: '2026-12-11',
      time: '11:54:00',
    });
  });
});
