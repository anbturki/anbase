import { githubUrl, licenseName, licenseUrl, withBasePath } from "@/lib/shared";

const LINKS = [
  { name: `${licenseName} licence`, href: licenseUrl },
  { name: "GitHub", href: githubUrl },
  { name: "npm", href: "https://www.npmjs.com/org/anbase" },
  { name: "Docs for agents", href: withBasePath("/llms.txt") },
];

export function Footer() {
  return (
    <footer className="flex flex-wrap gap-x-6 gap-y-2 px-4 pt-4 pb-8 text-sm font-medium text-soft md:px-8">
      {LINKS.map(({ name, href }) => (
        <a key={name} href={href} className="hover:text-ink hover:underline">
          {name}
        </a>
      ))}
    </footer>
  );
}
