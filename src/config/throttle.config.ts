// config/throttle.config.ts
//
// Rate-limit tiers for plan §4.5. These constants are applied with the
// @Throttle() decorator on top of the global ThrottlerGuard default
// (100 req / 60s, see app.module.ts). A single route should not be abusable
// to hammer a database-backed operation, so the highest-attack-surface auth
// endpoints get tighter per-IP budgets:
//
//   register        5 / min   account-creation spam
//   login          10 / min   credential stuffing
//   refresh        20 / min   refresh-token abuse (still the most generous of
//                             the strict tier — multi-tab clients legitimately
//                             rotate several times a minute)
//   forgot-password 3 / min   email bombing
//
// Tracking is per-IP for now. Plan §4.5 asks for "IP + user-based composite
// keys where authenticated", which needs a storage backend that can key on
// both — Redis, swapped in at M8 (§M8 also owns tuning these numbers against
// load tests). Until then these values stand as documented defaults.

export const AUTH_REGISTER_THROTTLE = { limit: 5, ttl: 60_000 };
export const AUTH_LOGIN_THROTTLE = { limit: 10, ttl: 60_000 };
export const AUTH_REFRESH_THROTTLE = { limit: 20, ttl: 60_000 };
export const AUTH_FORGOT_PASSWORD_THROTTLE = { limit: 3, ttl: 60_000 };
export const MEDIA_UPLOAD_THROTTLE = { limit: 10, ttl: 60_000 };
export const COMMENT_CREATE_THROTTLE = { limit: 5, ttl: 60_000 };
