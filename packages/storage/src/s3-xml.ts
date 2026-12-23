// The S3 API answers multipart calls in a few flat XML elements; reading
// them needs no XML parser (docs.aws.amazon.com/AmazonS3/latest/API/API_CreateMultipartUpload.html).

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/** The text of the first `<tag>` element, unescaped; undefined when there is none. */
export function xmlText(xml: string, tag: string): string | undefined {
  const match = xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`));
  if (match?.[1] === undefined) return undefined;
  return match[1].replace(/&(?:amp|lt|gt|quot|apos);/g, (entity) => {
    return ENTITIES[entity] ?? entity;
  });
}

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}
