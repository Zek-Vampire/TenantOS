# Day 1 authentication acceptance plan

Planned coverage only. Use node:test and node:assert/strict, real Argon2id,
JWT verification and random tokens with ephemeral test keys. Use isolated real
MongoDB databases for concurrency and scope tests. Exercise actual Express
middleware at integration time. Use controlled time for expiry boundaries.

## Day 2 — identity and credentials

First agree identity storage, trusted role and tenant resolver, registration policy,
name validation, duplicate disclosure, secret provisioning and dependency support.
Obtain repository projections and an isolated database fixture from Member 4.

- Reject missing fields, blank name, invalid email, password outside 8–128 and
  injected administrator role before writes. Verify email normalization, unique
  index races and duplicate handling under the approved identity scope.
- Register as member. Verify persisted encoded Argon2id hash against original
  password, distinct salts for repeated passwords and no plaintext or returned hash.
- Correct login creates one owned session with digest only. Wrong password and
  unknown email perform verification and give identical status, code and body.
  Inactive account, missing membership and suspended tenant issue no tokens.
- Exercise invalid config, database failures and serialization. Assert no secrets,
  internal errors or raw records in responses and logs.
- Verify a valid signed token. Reject expired, tampered, wrong-key, wrong issuer,
  wrong audience, unsigned and non-HS256 tokens, future iat and each missing or
  mistyped claim. Check fresh jti and session-bounded expiry.

## Day 3 — sessions and Express

Require real conditional writes and the agreed controller and cookie contract.

- Exchange a valid refresh token. Confirm a new digest, same owner and sid,
  unchanged deadline and fresh access token. Reject expired, revoked, unknown and
  reused tokens. Race two independent clients on one digest. Require exactly one
  success, one generic 401 and only the winning digest usable.
- Deny logout by a different user. After owner logout, reject both the previously
  valid JWT and refresh token. Race refresh with logout and verify final revocation.
- Seed Acme and Globex with overlapping IDs. Try each token against the other
  tenant in both directions. Check generic 401, no foreign reads or writes, and
  no lookup before JWT tenant comparison. Trace user and session queries to the
  resolved connection (master only for hybrid identity). Try spoofed tenant inputs.
- Disable or remove user, change role and revoke membership after signing.
  Verify immediate denial or updated role. Reject mismatched sid owner. Assert
  exact frozen req.auth, generic middleware errors, safe 5xx propagation, cookie
  rotation and clearing, allowlisted me output and no refresh token in JSON.
- Rerun npm test and npm run check:config in backend. Keep Week 1 tenant,
  branding, configuration and isolation coverage green.
