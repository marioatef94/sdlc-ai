import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import standaloneCode from "ajv/dist/standalone/index.js";

const packageRoot = path.resolve(import.meta.dirname, "..");
const schemaRoot = path.join(packageRoot, "framework", "schemas");
const outputRoot = path.join(packageRoot, "dist", "validation");
const outputFile = path.join(outputRoot, "standalone-validators.cjs");

const schemaNames = fs.readdirSync(schemaRoot)
  .filter((name) => name.endsWith(".schema.json"))
  .sort((left, right) => left.localeCompare(right));
const schemas = Object.fromEntries(schemaNames.map((name) => [
  name,
  JSON.parse(fs.readFileSync(path.join(schemaRoot, name), "utf8")),
]));

const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true } });
addFormats(ajv);
for (const name of schemaNames) ajv.addSchema(schemas[name], name);

const exports = Object.fromEntries(schemaNames.map((name) => [
  name.replace(/[^A-Za-z0-9_$]/g, "_"),
  name,
]));
const require = createRequire(import.meta.url);
const equal = require("ajv/dist/runtime/equal").default;
const ucs2length = require("ajv/dist/runtime/ucs2length").default;
const formatsSource = fs.readFileSync(require.resolve("ajv-formats/dist/formats"), "utf8")
  .replace(/\n?\/\/# sourceMappingURL=.*$/m, "");
const runtime = [
  "const __ajvFormats = (() => { const exports = {};",
  formatsSource,
  "return exports; })();",
  `const __equal = ${equal.toString()};`,
  `const __ucs2length = ${ucs2length.toString()};`,
].join("\n");
const standalone = standaloneCode(ajv, exports)
  .replaceAll('require("ajv-formats/dist/formats")', "__ajvFormats")
  .replaceAll('require("ajv/dist/runtime/equal").default', "__equal")
  .replaceAll('require("ajv/dist/runtime/ucs2length").default', "__ucs2length");
if (/\brequire\s*\(/.test(standalone)) throw new Error("Generated validators still contain runtime requires");
const banner = "/* Generated from framework/schemas/** using Ajv standalone. Do not edit. */\n";
const source = `${banner}${runtime}\n${standalone}`;

fs.mkdirSync(outputRoot, { recursive: true });
const previous = fs.existsSync(outputFile) ? fs.readFileSync(outputFile, "utf8") : undefined;
if (previous !== source) fs.writeFileSync(outputFile, source, "utf8");
