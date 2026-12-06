import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath } from "../framework/paths.js";
import { canonicalRepoPaths, expandHomePath } from "../workspace/repo-registration.js";
import { discoverRepositories } from "../workspace/repo-discovery.js";
import { CliError, type Deps } from "../types/index.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import * as fs from "node:fs";

/** Read-only: lists candidates for `poimen repo add`; never registers or writes. */
export function runRepoDiscoverCommand(cwd: string, opts: { root: string[]; json: boolean }, deps: Pick<Deps, "out">): number {
  const controlRoot = path.resolve(cwd);
  for (const root of opts.root) {
    const resolved = path.resolve(controlRoot, expandHomePath(root));
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) throw new CliError(`--root is not an accessible directory: ${root}`);
  }
  const discovery = discoverNamespace(controlRoot);
  let registered = new Set<string>();
  if (discovery.status === "configured") {
    const localFile = path.join(controlRoot, localPath(discovery.ns, "config.yaml"));
    if (fs.existsSync(localFile)) registered = new Set(canonicalRepoPaths(controlRoot, readBoundedYaml(localFile)));
  }
  const candidates = discoverRepositories(controlRoot, opts.root).map((candidate) => ({ ...candidate, registered: registered.has(candidate.path) }));
  if (opts.json) { deps.out(JSON.stringify({ candidates }, null, 2)); return 0; }
  if (!candidates.length) { deps.out("No Git repositories found. Use --root <directory> to scan another folder."); return 0; }
  for (const c of candidates) deps.out(`${c.registered ? "registered " : "available  "} ${c.suggestedId}  ${c.path}  [${c.kind}${c.monorepo ? ", monorepo" : ""}]`);
  deps.out("Register with: poimen repo add --path <path>  (nothing was registered)");
  return 0;
}
