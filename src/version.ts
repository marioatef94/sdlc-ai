import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { name?: unknown; version?: unknown };

if (typeof pkg.version !== "string" || pkg.version.length === 0) {
  throw new Error("Poimen package version is missing or invalid.");
}

export const POIMEN_VERSION = pkg.version;

if (typeof pkg.name !== "string" || pkg.name.length === 0) {
  throw new Error("Poimen package name is missing or invalid.");
}

export const POIMEN_PACKAGE_NAME = pkg.name;
