// common/pipes/parse-cuid.pipe.ts
//
// Validates route :id params that must be a Prisma cuid() (the @default(cuid())
// on every model's String @id). Plan §6.11 calls for ParseUUIDPipe/ParseCuidPipe
// on all :id params — ids are opaque to the outside world, so a malformed one
// should 400 up front instead of becoming a pointless (and slightly probing)
// DB lookup. Prisma's cuid generator produces 25 lowercase [0-9a-z] chars
// starting with 'c'.

import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

const CUID_REGEX = /^(c[0-9a-z]{24}|tr_[0-9a-zA-Z_-]+)$/;

@Injectable()
export class ParseCuidPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !CUID_REGEX.test(value)) {
      throw new BadRequestException(
        'Validation failed (cuid string is expected)',
      );
    }
    return value;
  }
}
