import { createMDX } from "fumadocs-mdx/next";

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  output: "export",
  basePath: process.env.DOCS_BASE_PATH ?? "",
  // Published links end with a slash.
  trailingSlash: true,
  images: { unoptimized: true },
};

export default withMDX(config);
