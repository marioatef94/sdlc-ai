import { createRequire } from "node:module";

export interface CliPackageInfo {
  name: string;
  version: string;
}

const require = createRequire(import.meta.url);

/** The CLI's own package identity — the single authoritative version source (cli.ts uses the same file). */
export function loadCliPackageInfo(): CliPackageInfo {
  const pkg = require("../../package.json") as { name: string; version: string };
  return { name: pkg.name, version: pkg.version };
}
