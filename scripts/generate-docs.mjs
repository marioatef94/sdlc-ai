import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocsData, renderDocsHtml } from "./docs-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const data = buildDocsData(root);
const outputRoot = path.join(root, ".docs-dist");
const dataDir = path.join(outputRoot, "data");
const sourceAssets = path.join(root, "docs-src", "assets");
const brandAssets = path.join(root, ".github", "assets", "brand");

fs.rmSync(outputRoot, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });
fs.cpSync(sourceAssets, path.join(outputRoot, "assets"), { recursive: true });
fs.cpSync(brandAssets, path.join(outputRoot, "assets", "brand"), {
  recursive: true,
  filter: (source) => path.basename(source) !== "README.md",
});
fs.writeFileSync(path.join(dataDir, "poimen-docs.json"), `${JSON.stringify(data, null, 2)}\n`);
fs.writeFileSync(path.join(outputRoot, "index.html"), `${renderDocsHtml(data)}\n`);
fs.writeFileSync(path.join(outputRoot, ".nojekyll"), "");
console.log(`Generated Poimen documentation: ${data.commands.length} commands, ${data.workflows.length} workflows, ${data.adapters.length} adapters, ${data.integrations.providers.length} providers.`);
