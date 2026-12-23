import { renderToString } from "react-dom/server";
import { BlockEditor } from "../../src/block-editor";
import { fromMarkdown, toMarkdown } from "../../src/markdown";

const html = renderToString(
  <BlockEditor defaultValue={fromMarkdown("# Title")} />,
);
const markdown = toMarkdown(fromMarkdown('Use [tool id="a"]'));
process.stdout.write(
  JSON.stringify({ hasWindow: typeof window !== "undefined", html, markdown }),
);
