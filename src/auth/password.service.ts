// auth/password.service.ts
//
// Single place for password hashing/verification — argon2id per §4.1 of the
// plan (never bcrypt unless an ops constraint forces it). Cost params come
// from ConfigService so they're env-configurable without a code change.
//
// Usage: inject PasswordService, call hash() on signup/password-change and
// verify() on login. Never log the hash or the raw password.

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';

@Injectable()
export class PasswordService {
  private readonly memoryCost: number;
  private readonly timeCost: number;
  private readonly parallelism: number;

  constructor(config: ConfigService) {
    const argon2Settings = config.get<{
      memoryCost: number;
      timeCost: number;
      parallelism: number;
    }>('argon2')!;
    this.memoryCost = argon2Settings.memoryCost;
    this.timeCost = argon2Settings.timeCost;
    this.parallelism = argon2Settings.parallelism;
  }

  async hash(password: string): Promise<string> {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: this.memoryCost,
      timeCost: this.timeCost,
      parallelism: this.parallelism,
    });
  }

  async verify(hash: string, password: string): Promise<boolean> {
    return argon2.verify(hash, password);
  }
}
