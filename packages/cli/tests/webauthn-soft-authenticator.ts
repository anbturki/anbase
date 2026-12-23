import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
} from "node:crypto";

// A software authenticator for tests: an ES256 key pair answering WebAuthn
// Level 3 ceremonies with "none" attestation (sections 6.1 authenticator
// data, 6.5.4 attestation object, 8.7 none format). Only what the server
// side reads is produced.

type CborValue = number | string | Uint8Array | Map<number | string, CborValue>;

const CBOR_MAJOR = {
  unsigned: 0,
  negative: 1,
  bytes: 2,
  text: 3,
  map: 5,
} as const;
const ONE_BYTE = 24;
const TWO_BYTES = 25;
const BYTE = 256;
const TWO_BYTE_LIMIT = 65_536;

function cborHead(major: number, value: number): number[] {
  const type = major << 5;
  if (value < ONE_BYTE) return [type | value];
  if (value < BYTE) return [type | ONE_BYTE, value];
  if (value < TWO_BYTE_LIMIT)
    return [type | TWO_BYTES, value >> 8, value & 0xff];
  throw new Error("cbor: value too large for this test encoder");
}

function concat(...parts: (Uint8Array | number[])[]): Uint8Array {
  return Uint8Array.from(parts.flatMap((part) => Array.from(part)));
}

function cbor(value: CborValue): Uint8Array {
  if (typeof value === "number") {
    if (value >= 0) return concat(cborHead(CBOR_MAJOR.unsigned, value));
    return concat(cborHead(CBOR_MAJOR.negative, -1 - value));
  }
  if (typeof value === "string") {
    const bytes = new TextEncoder().encode(value);
    return concat(cborHead(CBOR_MAJOR.text, bytes.length), bytes);
  }
  if (value instanceof Uint8Array) {
    return concat(cborHead(CBOR_MAJOR.bytes, value.length), value);
  }
  const entries = [...value.entries()].flatMap(([key, item]) => [
    cbor(key),
    cbor(item),
  ]);
  return concat(cborHead(CBOR_MAJOR.map, value.size), ...entries);
}

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function sha256(data: Uint8Array | string): Uint8Array {
  return new Uint8Array(createHash("sha256").update(data).digest());
}

const FLAG = { userPresent: 0x01, userVerified: 0x04, attested: 0x40 } as const;
// COSE (RFC 9053): kty EC2, alg ES256, crv P-256.
const COSE = {
  kty: 1,
  alg: 3,
  crv: -1,
  x: -2,
  y: -3,
  ec2: 2,
  es256: -7,
  p256: 1,
} as const;
const AAGUID = new Uint8Array(16);
const CREDENTIAL_ID_BYTES = 16;

function uint32(value: number): number[] {
  return [
    value >>> 24,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function uint16(value: number): number[] {
  return [value >> 8, value & 0xff];
}

export interface CeremonyOptions {
  readonly challenge: string;
  readonly rpId: string;
  readonly origin: string;
  readonly userVerified: boolean;
}

/** One credential on one device: register it once, then sign in with it. */
export class SoftAuthenticator {
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  readonly credentialId = new Uint8Array(randomBytes(CREDENTIAL_ID_BYTES));
  private counter = 0;

  constructor() {
    const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.privateKey = pair.privateKey;
    this.publicKey = pair.publicKey;
  }

  get id(): string {
    return base64url(this.credentialId);
  }

  private coseKey(): Uint8Array {
    const jwk = this.publicKey.export({ format: "jwk" });
    const coordinate = (value: string | undefined) =>
      new Uint8Array(Buffer.from(value ?? "", "base64url"));
    return cbor(
      new Map<number, CborValue>([
        [COSE.kty, COSE.ec2],
        [COSE.alg, COSE.es256],
        [COSE.crv, COSE.p256],
        [COSE.x, coordinate(jwk.x)],
        [COSE.y, coordinate(jwk.y)],
      ]),
    );
  }

  private authData(rpId: string, flags: number, attested: boolean): Uint8Array {
    const head = concat(sha256(rpId), [flags], uint32(this.counter));
    if (!attested) return head;
    return concat(
      head,
      AAGUID,
      uint16(this.credentialId.length),
      this.credentialId,
      this.coseKey(),
    );
  }

  private clientData(type: string, options: CeremonyOptions): Uint8Array {
    const json = {
      type,
      challenge: options.challenge,
      origin: options.origin,
      crossOrigin: false,
    };
    return new TextEncoder().encode(JSON.stringify(json));
  }

  private flags(options: CeremonyOptions, extra = 0): number {
    const verified = options.userVerified ? FLAG.userVerified : 0;
    return FLAG.userPresent | verified | extra;
  }

  /** A registration response (navigator.credentials.create) as JSON. */
  register(options: CeremonyOptions): Record<string, unknown> {
    const authData = this.authData(
      options.rpId,
      this.flags(options, FLAG.attested),
      true,
    );
    const attestationObject = cbor(
      new Map<string, CborValue>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ]),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      response: {
        clientDataJSON: base64url(this.clientData("webauthn.create", options)),
        attestationObject: base64url(attestationObject),
        transports: ["internal"],
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }

  /** An assertion (navigator.credentials.get) as JSON. */
  authenticate(options: CeremonyOptions): Record<string, unknown> {
    this.counter += 1;
    const authData = this.authData(options.rpId, this.flags(options), false);
    const clientData = this.clientData("webauthn.get", options);
    const signature = sign(
      "sha256",
      concat(authData, sha256(clientData)),
      this.privateKey,
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      response: {
        authenticatorData: base64url(authData),
        clientDataJSON: base64url(clientData),
        signature: base64url(new Uint8Array(signature)),
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }
}
