// common/pipes/parse-cuid.pipe.spec.ts
//
// ParseCuidPipe guards :id params: well-formed Prisma cuids pass through,
// everything else 400s up front (plan §6.11) instead of becoming a DB lookup.

import { BadRequestException } from '@nestjs/common';
import { ParseCuidPipe } from './parse-cuid.pipe';

describe('ParseCuidPipe', () => {
  const pipe = new ParseCuidPipe();

  it('passes a valid Prisma cuid through unchanged', () => {
    const id = 'c' + '0'.repeat(24);
    expect(pipe.transform(id, {})).toBe(id);
  });

  it('rejects strings that do not look like a cuid', () => {
    for (const bad of [
      '',
      'me',
      '123',
      'c' + 'X'.repeat(24),
      'c' + '0'.repeat(23),
    ]) {
      expect(() => pipe.transform(bad, {})).toThrow(BadRequestException);
    }
  });
});
