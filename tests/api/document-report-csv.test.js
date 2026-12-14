import { describe, expect, it } from 'vitest';
import { toCsv } from '../../server/src/services/documents.js';

describe('document report CSV', () => {
  it('keeps multiline and quoted values within a single correctly escaped row', () => {
    expect(toCsv(
      ['Employee', 'Required Document'],
      [['Doe, Jane', 'Passport\nfront\r\nback "copy"']]
    )).toBe('"Employee","Required Document"\r\n"Doe, Jane","Passport front back ""copy"""');
  });
});
