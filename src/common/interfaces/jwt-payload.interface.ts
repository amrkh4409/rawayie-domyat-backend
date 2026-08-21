// auth/interfaces/jwt-payload.interface.ts
//
// Shared shape for the JWT claims we sign and verify. `tokenType` keeps
// access and refresh tokens separate — a refresh token must never satisfy
// an access-protected route and vice versa.

import { Role } from 'generated/prisma/client';

export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  tokenType: 'access' | 'refresh';
}
