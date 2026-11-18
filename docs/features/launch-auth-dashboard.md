# Launch, authentication and dashboard

Status: Phase 1 slice implemented and locally validated; later slices remain planned. See [evidence and limits](../implementation/phase-01.md). Delivery: [Phase 1](../phases/phase-01-foundation.md).

## Purpose and player flow

Give players a secure, understandable route from launch to mode selection.

Launch → compatibility check → register/login → dashboard → select public or private mode.

## Reference findings

Original requirement; no reference implementation internals established. Evidence boundaries: [research index](../research/README.md). This document specifies our own frontend/backend design.

## Proposed rules

Accounts required for MVP. Show server maintenance and unsupported WebGL before a long download. Dashboard distinguishes saved public progress from temporary private matches (D04/D24). See [decision register](../requirements/gameplay-decisions.md) for mode-wide defaults.

## Frontend / game client

Build launch, login/register and dashboard routes; shared forms and notices; session restoration; inline validation; submit/loading/error states and keyboard focus.

## Backend authority

Normalize unique email/username, hash passwords, rate-limit auth, issue/revoke cookie sessions and return only authorized profile summaries. CSRF-protect mutations; prevent account enumeration.

## Persistence and interfaces

User, AuthSession and Profile in PostgreSQL; never persist plain passwords. Basic dashboard progression fields start at zero.

POST /auth/register, /auth/login, /auth/refresh, /auth/logout; GET /me and /content/manifest. Full envelopes, authentication and errors: [contracts](../architecture/api-and-event-contracts.md).

## Assets and dependencies

Original logo/wordmark, restrained background art, loading fallback; no mandatory 3D asset before login.

Depends on: Foundation contracts/content definitions; no prior feature dependency.

## Failure handling

Expired cookie returns to login with safe route preserved; duplicate username reports form error; failed content manifest offers retry.

## Acceptance criteria

- Register/login/logout round trip; unauthorized dashboard API rejected.
- Refresh and session revocation work; password and cookie never appear in client logs.
- Keyboard and 390/768/1440px layouts remain usable.
