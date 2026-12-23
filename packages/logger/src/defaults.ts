/** The log ring's defaults, alone in an entry that loads no package, for code that must not load pino. */
export const LOG_RING_DEFAULTS = {
  capacity: 500,
  maxLineLength: 16_384,
} as const;
