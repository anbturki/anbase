---
name: anbase-crypto
description: Three independent, node:crypto-only primitives for at-rest secret encryption, one-way keyed digests, and payload signing - an AES-256-GCM symmetric cipher (createSecretCipher) for encrypting a secret value (an API key, an OAuth refresh token, any string) before storing it, an HMAC-SHA256 keyed digest (createHmacDigest) for hashing a bearer secret (an API key, a service token) so it can be verified by recompute-and-compare but never decrypted back to plaintext, and an Ed25519 asymmetric signer (createEd25519Signer) for signing and verifying a payload (a webhook body, an event envelope, an audit record). Use whenever a project needs to encrypt a secret before writing it to a database or config store, decrypt one read back out, hash a credential for at-rest storage that must never be reversible, verify a presented credential against its stored digest, sign an outbound payload so a receiver can verify it wasn't tampered with, or verify an inbound signed payload. Not a JWT library, not a KMS/HSM client, not TLS - it wraps node:crypto directly with no external dependency.
---

# @anbase/crypto

At-rest secret encryption, one-way keyed digests, and payload signing:
AES-256-GCM, HMAC-SHA256, and Ed25519, `node:crypto` only, no external
dependency. Three independent primitives that don't share any code - use
whichever one fits (or several).

See the `anbase` skill for how to install it and how to propose changes.

## What it exports (`src/index.ts`)

- `secret-cipher.ts` - `createSecretCipher(keyBase64)` -> `SecretCipher`
  (`{ encrypt(plaintext): string; decrypt(ciphertext): string }`),
  `SecretCipherError`
- `hmac-digest.ts` - `createHmacDigest(keyBase64)` -> `HmacDigest`
  (`{ digest(secret): HmacDigestResult; verify(secret, digested): boolean }`),
  `HmacDigestResult` (`{ digest: string; hashVersion: string }`),
  `HmacDigestError`
- `ed25519-signer.ts` - `createEd25519Signer(seedBase64)` -> `Ed25519Signer`
  (`{ sign(payload): SignedPayload; verify(payload, signed): boolean }`),
  `SignedPayload` (`{ signature: string; signedAtMs: number }`),
  `Ed25519SignerError`

`createSecretCipher` and `createHmacDigest` both take a base64-encoded
32-byte key. `createEd25519Signer` takes a base64-encoded 32-byte raw
Ed25519 seed (RFC 8410). **All three throw their dedicated error class at
construction time** if the decoded key/seed is the wrong length - fail
fast, not on first use.

## Usage: secret cipher (AES-256-GCM)

```ts
import { createSecretCipher } from "@anbase/crypto";

const cipher = createSecretCipher(process.env.SECRET_CIPHER_KEY_BASE64!);
const ciphertext = cipher.encrypt("api-key-value");
const plaintext = cipher.decrypt(ciphertext);
```

Ciphertext serializes as three dot-separated base64 parts: `iv.authTag.body`
(base64's alphabet has no `.`, so the join is unambiguous). Each `encrypt`
call uses a fresh random IV, so encrypting the same plaintext twice produces
different ciphertext. `decrypt` throws `SecretCipherError` - never the raw
`node:crypto` error - if the ciphertext isn't three parts, the auth tag
doesn't verify (tampered IV, tag, or body), or the wrong key is used.

## Usage: HMAC digest (one-way, verify-by-recompute)

```ts
import { createHmacDigest } from "@anbase/crypto";

const hasher = createHmacDigest(process.env.API_KEY_HASH_SECRET_BASE64!);
const digested = hasher.digest("api-key-value");
// digested: { digest: string; hashVersion: string } - store both fields

const isSameSecret = hasher.verify("api-key-value", digested);
```

Use this, not `createSecretCipher`, whenever the plaintext must never come
back out - API keys, service tokens, anything you only ever need to compare
against a presented value, never redisplay. `digest` is deterministic (same
secret + same key -> same digest every time, no random IV) because
verification recomputes it and compares, unlike the cipher's intentionally
randomized ciphertext. `verify` compares with `node:crypto.timingSafeEqual`
(constant-time, so a mismatched digest can't be distinguished by timing) and
returns `false` - never throws - for a tampered secret, a tampered digest, a
malformed base64 digest, a digest from a different key, or a mismatched
`hashVersion`. **Store `hashVersion` alongside `digest`** and pass the whole
`HmacDigestResult` back into `verify`: today it is always `"hmac-sha256-v1"`,
but the field exists so a future algorithm change in this package can still
verify digests stored under an older version instead of forcing a mass
rehash migration.

## Usage: Ed25519 signer

```ts
import { createEd25519Signer } from "@anbase/crypto";

const signer = createEd25519Signer(process.env.SIGNING_SEED_BASE64!);
const signed = signer.sign(JSON.stringify({ id: "evt_1" }));
// signed: { signature: string; signedAtMs: number }

const isValid = signer.verify(JSON.stringify({ id: "evt_1" }), signed);
```

`verify` returns `false` for a tampered payload, a tampered signature, a
signature from a different signer, or even a malformed base64 signature
string - it never throws, so a caller can branch on the boolean directly
without a try/catch.

## Common mistakes

| Mistake | Why it's wrong |
|---|---|
| Passing a raw UTF-8 string or hex string as the key/seed | All three constructors expect **base64**-encoded bytes (32-byte AES key, 32-byte HMAC key, 32-byte Ed25519 seed) - a wrong-length decode throws immediately |
| Using `createSecretCipher` for an API key/service token instead of `createHmacDigest` | A reversible cipher means anyone with the key (or a DB dump plus a leaked key) can recover the plaintext credential - a credential you only ever compare, never redisplay, belongs behind a one-way digest instead |
| Catching `SecretCipherError`/`HmacDigestError`/`Ed25519SignerError` at every call site instead of once at composition root | They're thrown at construction time for a bad key/seed - construct the cipher/hasher/signer once during startup, not per-request |
| Hand-splitting `iv.authTag.body` yourself | Always round-trip through `cipher.decrypt()` - the three-part format and part order are this package's internal serialization, not a stable public wire format to reimplement elsewhere |
| Discarding `hashVersion` and storing only the `digest` string | `verify` needs the whole `HmacDigestResult` back; dropping `hashVersion` breaks the one seam this primitive has for a future algorithm migration |
| Comparing `verify()`'s boolean result as if a `false` tells you *why* it failed | It doesn't distinguish tampering from a wrong signer/key from a malformed input - treat any `false` as "reject," same posture as `@anbase/auth`'s `verifyPayload` |
| Reusing one cipher/hasher/signer instance across unrelated secrets/keys | Each `createSecretCipher`/`createHmacDigest`/`createEd25519Signer` call is bound to one key/seed - use a separate instance (or a keyed registry) per distinct key, don't smuggle multiple keys through one instance |

## Don't hand-roll this

Replaces a hand-written AES-GCM wrapper around `node:crypto`'s
`createCipheriv`/`createDecipheriv` (IV generation, auth-tag handling,
ciphertext serialization), a hand-written HMAC digest-and-compare wrapper
(getting the constant-time comparison right via `timingSafeEqual`, and not
skipping it in favor of `===` on strings), and a hand-written Ed25519
sign/verify wrapper (including the PKCS8 DER envelope needed to turn a raw
32-byte seed into a `KeyObject`) - all three fiddly to get right and easy to
get subtly wrong (reused IVs, unverified auth tags, timing-unsafe digest
comparison, wrong DER prefix).
