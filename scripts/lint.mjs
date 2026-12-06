// Zero-dependency hygiene lint. Intentionally small: it enforces rules that are cheap,
// unambiguous and tool-free. Heavier linters can be layered on later without changing this.
import * as fs from "node:fs";
import * as path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const roots = ["src", "tests", "scripts"];
const problems = [];

const rules = [
  { id: "merge-marker", test: (line) => /^(<{7}|={7}|>{7})( |$)/.test(line), message: "unresolved merge marker" },
  { id: "debugger", test: (line) => /^\s*debugger;?\s*$/.test(line), message: "debugger statement" },
  { id: "focused-test", test: (line) => /\b(it|describe|test)\.only\(/.test(line), message: "focused test (.only) would silently skip the suite" },
  { id: "trailing-whitespace", test: (line) => /[ \t]+$/.test(line), message: "trailing whitespace" },
  { id: "tab-indent", test: (line) => /^\t+/.test(line), message: "tab indentation (use spaces)" },
];

function walk(directory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolute);
    else if (/\.(ts|mjs|js)$/.test(entry.name)) check(absolute);
  }
}

function check(file) {
  const relative = path.relative(root, file);
  const text = fs.readFileSync(file, "utf8");
  if (text.length && !text.endsWith("\n")) problems.push(`${relative}: missing final newline`);
  text.split("\n").forEach((line, index) => {
    for (const rule of rules) if (rule.test(line)) problems.push(`${relative}:${index + 1}: ${rule.message}`);
  });
}

// Public text must not say which agents were tested or checked live (N-10); mirrors the docs-repo test.
const PUBLIC_TEXT_PATTERN = /checked live|live[- ]verified|live (codex|claude)|(was|were|been) (tested|verified) (with|on|against)/i;
const publicFiles = ["README.md", "ROADMAP.md", "CHANGELOG.md", "CONTRIBUTING.md", ...(fs.existsSync(path.join(root, "docs")) ? fs.readdirSync(path.join(root, "docs")).filter((name) => name.endsWith(".md")).map((name) => `docs/${name}`) : [])];
for (const relative of publicFiles) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) continue;
  fs.readFileSync(file, "utf8").split("\n").forEach((line, index) => {
    if (PUBLIC_TEXT_PATTERN.test(line)) problems.push(`${relative}:${index + 1}: public text must not state which agents were tested or checked live`);
  });
}

for (const directory of roots) walk(path.join(root, directory));
if (problems.length) {
  console.error(problems.slice(0, 50).join("\n"));
  console.error(`\n${problems.length} lint problem(s).`);
  process.exit(1);
}
console.log("lint: no problems found");
