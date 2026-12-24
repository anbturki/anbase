export function JsonLd({ data }: { data: object[] }) {
  return data.map((entry) => (
    <script
      key={JSON.stringify(entry)}
      type="application/ld+json"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD has no other form, and "<" is escaped
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(entry).replaceAll("<", "\\u003c"),
      }}
    />
  ));
}
