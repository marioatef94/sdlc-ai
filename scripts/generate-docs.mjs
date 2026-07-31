import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocsData, renderDocsHtml } from "./docs-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const data = buildDocsData(root);
const dataDir = path.join(root, "docs/data");
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, "poimen-docs.json"), `${JSON.stringify(data, null, 2)}\n`);
fs.writeFileSync(path.join(root, "docs/index.html"), `${renderDocsHtml(data)}\n`);
console.log(`Generated Poimen documentation: ${data.commands.length} commands, ${data.workflows.length} workflows, ${data.adapters.length} adapters, ${data.integrations.providers.length} providers.`);
