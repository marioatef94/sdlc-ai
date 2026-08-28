import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const packageRoot = path.resolve(import.meta.dirname, "..");
const outputRoot = path.join(packageRoot, ".test-dist");
if (path.dirname(outputRoot) !== packageRoot || path.basename(outputRoot) !== ".test-dist") {
  throw new Error(`Refusing to prepare unexpected test directory: ${outputRoot}`);
}
fs.rmSync(outputRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });

const compiler = path.join(packageRoot, "node_modules", "typescript", "bin", "tsc");
const result = spawnSync(process.execPath, [compiler, "-p", "tsconfig.test.json"], {
  cwd: packageRoot,
  encoding: "utf8",
  shell: false,
});
if (result.status !== 0) {
  throw new Error(`Test compilation failed (${result.status})\n${result.stdout ?? ""}${result.stderr ?? ""}`);
}

for (const directory of ["framework", "dist", "scripts", "docs-src", ".github"]) {
  fs.cpSync(path.join(packageRoot, directory), path.join(outputRoot, directory), { recursive: true });
}
for (const file of ["package.json", "README.md", "CONTRIBUTING.md", "LICENSE"]) {
  fs.copyFileSync(path.join(packageRoot, file), path.join(outputRoot, file));
}
fs.copyFileSync(
  path.join(packageRoot, "dist", "validation", "standalone-validators.cjs"),
  path.join(outputRoot, "src", "validation", "standalone-validators.cjs"),
);

function copyTypeScriptSources(sourceDirectory, targetDirectory) {
  fs.mkdirSync(targetDirectory, { recursive: true });
  for (const entry of fs.readdirSync(sourceDirectory, { withFileTypes: true })) {
    const source = path.join(sourceDirectory, entry.name);
    const target = path.join(targetDirectory, entry.name);
    if (entry.isDirectory()) copyTypeScriptSources(source, target);
    else if (entry.isFile() && entry.name.endsWith(".ts")) fs.copyFileSync(source, target);
  }
}
copyTypeScriptSources(path.join(packageRoot, "src"), path.join(outputRoot, "src"));
