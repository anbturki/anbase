export function parseTrustedOrigins(value: string | undefined): string[] {
  if (value === undefined) {
    return [];
  }
  const origins = value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .filter(isAbsoluteOrigin);
  return [...new Set(origins)];
}

function isAbsoluteOrigin(candidate: string): boolean {
  try {
    return new URL(candidate).origin === candidate;
  } catch {
    return false;
  }
}
