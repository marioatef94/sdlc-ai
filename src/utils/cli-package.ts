import { POIMEN_PACKAGE_NAME, POIMEN_VERSION } from "../version.js";

export interface CliPackageInfo {
  name: string;
  version: string;
}

/** The CLI's own package identity from the shared package-metadata source. */
export function loadCliPackageInfo(): CliPackageInfo {
  return { name: POIMEN_PACKAGE_NAME, version: POIMEN_VERSION };
}
