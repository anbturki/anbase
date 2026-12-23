import { z } from "zod";

const HEX64_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Matches `openssl rand -hex 32` output exactly: 64 lowercase hex characters.
 * A bare `.min(32)` silently accepts a committed `.env.example` placeholder
 * of the wrong length or shape; this doesn't.
 */
export const hex64SecretSchema = z
  .string()
  .regex(
    HEX64_PATTERN,
    "must be 64 lowercase hex characters (openssl rand -hex 32)",
  );
