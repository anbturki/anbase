import { createMDX } from "fumadocs-mdx/next";

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  output: "export",
  basePath: process.env.DOCS_BASE_PATH ?? "",
  // GitHub Pages looks for docs/index.html, not docs.html, when docs/ exists.
  trailingSlash: true,
  images: { unoptimized: true },
};

export default withMDX(config);
