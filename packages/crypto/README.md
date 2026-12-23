# @anbase/crypto

At-rest secret encryption, one-way keyed digests, and payload signing:
AES-256-GCM, HMAC-SHA256, and Ed25519, `node:crypto` only.

Part of [anbase](../../README.md). Zero business logic: see the boundary
check at `tools/boundary/`.

## Usage

```ts
import {
  createSecretCipher,
  createHmacDigest,
  createEd25519Signer,
} from "@anbase/crypto";

const cipher = createSecretCipher(process.env.SECRET_CIPHER_KEY_BASE64!);
const ciphertext = cipher.encrypt("api-key-value");
const plaintext = cipher.decrypt(ciphertext);

const hasher = createHmacDigest(process.env.API_KEY_HASH_SECRET_BASE64!);
const digested = hasher.digest("api-key-value");
const isSameSecret = hasher.verify("api-key-value", digested);

const signer = createEd25519Signer(process.env.SIGNING_SEED_BASE64!);
const signed = signer.sign(JSON.stringify({ id: "evt_1" }));
const isValid = signer.verify(JSON.stringify({ id: "evt_1" }), signed);
```

`createSecretCipher` takes a base64-encoded 32-byte AES-256 key.
`createHmacDigest` takes a base64-encoded 32-byte HMAC key. `createEd25519Signer`
takes a base64-encoded 32-byte raw Ed25519 seed (RFC 8410). All three throw a
dedicated error class at construction time if the decoded key/seed is the
wrong length.

Use `createHmacDigest` for anything you must verify but never decrypt back to
plaintext (API keys, service tokens): it hashes, never encrypts, and every
digest carries a `hashVersion` so a future algorithm change can still verify
digests produced by an older version. Use `createSecretCipher` when you
genuinely need the plaintext back later.
