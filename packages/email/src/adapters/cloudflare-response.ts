export interface CloudflareSendResult {
  message_id?: string;
  delivered?: string[];
  queued?: string[];
  permanent_bounces?: string[];
}

interface CloudflareEmailResponse {
  result?: CloudflareSendResult | null;
}

function toAddressList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/**
 * `null` means the body could not be read as JSON at all - a schema drift a
 * caller should not fail an already-accepted send over. A readable body that
 * simply omits `result` is handled by the caller instead, since that still
 * carries a real (empty) acceptance list.
 */
export async function readSendResult(
  response: Response,
): Promise<CloudflareSendResult | null> {
  try {
    const parsed = (await response.json()) as CloudflareEmailResponse;
    return parsed.result ?? {};
  } catch {
    return null;
  }
}

export function wasAccepted(result: CloudflareSendResult, to: string): boolean {
  const recipient = to.toLowerCase();
  const accepted = [
    ...toAddressList(result.delivered),
    ...toAddressList(result.queued),
  ];
  return accepted.some((address) => address.toLowerCase() === recipient);
}
