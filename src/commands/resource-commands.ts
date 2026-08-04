import * as fs from "node:fs";
import * as path from "node:path";
import { parse as parseYaml } from "yaml";
import type { Deps, FrameworkContext } from "../types/index.js";
import { CliError } from "../types/index.js";
import { loadFramework } from "../config/framework-loader.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { localPath, projectPath } from "../framework/paths.js";
import { readNormalizedOperatingIdentity } from "../config/scope.js";
import { withProjectIntegrationCatalog } from "../integrations/project-catalog.js";
import { emitDataTable } from "../ui/data-table.js";
import { repoTypeLabel } from "../ui/views/repos.js";
import { nativeConfigCommand } from "../ui/native-handoff.js";
import { isPlausibleBranchName } from "../workspace/repo-registration.js";
import { serializeProjectConfig } from "../config/project-config.js";
import { SchemaValidator } from "../validation/schema-validator.js";
import { validateProjectMembership } from "../validation/semantic-validator.js";
import { applyPlan } from "../materialization/executor.js";

function readState(cwd: string): { ctx: FrameworkContext; project: any; local: any; ns: any } {
  const root = path.resolve(cwd);
  const result = discoverNamespace(root);
  if (result.status !== "configured") {
    throw new CliError("Poimen is not configured here. Run this command from a configured workspace control repo.");
  }
  const ns = result.ns;
  const project = parseYaml(fs.readFileSync(path.join(root, projectPath(ns, "project.yaml")), "utf8")) as any;
  const localFile = path.join(root, localPath(ns, "config.yaml"));
  const local = fs.existsSync(localFile) ? parseYaml(fs.readFileSync(localFile, "utf8")) as any : {};
  const ctx = withProjectIntegrationCatalog(loadFramework(), root, ns);
  return { ctx, project, local, ns };
}

export function runRepoListCommand(cwd: string, deps: Pick<Deps, "out">): number {
  const { project, local } = readState(cwd);
  const identity = readNormalizedOperatingIdentity(project);
  if (identity?.mode !== "workspace" || identity.workspaceRole !== "root") {
    throw new CliError("poimen repo list requires a workspace control repo. Run it from the workspace root registry.");
  }
  const repos = project.workspace?.repos ?? [];
  if (!repos.length) {
    deps.out("No repos registered.");
    deps.out("Add one:  poimen repo add");
    return 0;
  }
  emitDataTable<any>(repos.map((repo: any) => {
    const binding = local.repo_connections?.[repo.id]?.path;
    return {
      id: repo.id, name: repo.display_name ?? repo.id,
      type: repoTypeLabel(repo.classification?.repo_type),
      enabled: repo.enabled === false ? "Disabled" : "Enabled",
      placement: repo.knowledge?.placement_policy ?? "target-repo",
      base: repo.base_branch ?? project.source_control?.default_base_branch ?? "master",
      initialized: repo.knowledge?.initialization_status ?? "registered",
      binding: binding ? "Available" : "Missing",
      path: binding ?? "—",
    };
  }), [
    { header: "REPO ID", value: (row) => row.id },
    { header: "NAME", value: (row) => row.name },
    { header: "TYPE", value: (row) => row.type },
    { header: "BASE", value: (row) => row.base },
    { header: "PLACEMENT", value: (row) => row.placement },
    { header: "BINDING", value: (row) => row.binding === "Available" ? `Available: ${row.path}` : "Missing" },
    { header: "STATUS", value: (row) => `${row.enabled}; ${row.initialized}` },
  ], deps.out);
  deps.out(`${repos.length} registered repo${repos.length === 1 ? "" : "s"}.`);
  return 0;
}

export async function runRepoUpdateCommand(
  cwd: string,
  repoId: string,
  baseBranch: string,
  opts: { dryRun: boolean; yes: boolean },
  deps: Pick<Deps, "out" | "confirm">,
): Promise<number> {
  const root = path.resolve(cwd);
  const { ctx, project, ns } = readState(root);
  const identity = readNormalizedOperatingIdentity(project);
  if (identity?.mode !== "workspace" || identity.workspaceRole !== "root") {
    throw new CliError("poimen repo update requires a workspace control repo.");
  }
  const normalizedBase = baseBranch.trim();
  if (!isPlausibleBranchName(normalizedBase)) throw new CliError(`Invalid base branch "${baseBranch}".`);
  const candidate = structuredClone(project);
  const repo = candidate.workspace?.repos?.find((entry: any) => entry.id === repoId);
  if (!repo) throw new CliError(`Repo "${repoId}" is not registered.`);
  repo.base_branch = normalizedBase;
  new SchemaValidator(ctx).assertValid("project.schema.json", candidate, projectPath(ns, "project.yaml"));
  validateProjectMembership(ctx, candidate);
  const rel = projectPath(ns, "project.yaml");
  const current = fs.readFileSync(path.join(root, rel), "utf8");
  const desiredContent = serializeProjectConfig(candidate);
  if (current === desiredContent) {
    deps.out(`Repo "${repoId}" already uses base branch "${normalizedBase}".`);
    return 0;
  }
  deps.out(`Repo base branch: ${repoId} -> ${normalizedBase}`);
  if (opts.dryRun) {
    deps.out("Dry run: no files were changed.");
    return 0;
  }
  if (!opts.yes && !await deps.confirm("Save this repo base-branch change? [y/N]")) {
    deps.out("Configuration cancelled. No files were changed.");
    return 1;
  }
  applyPlan({ root }, { entries: [{
    path: rel, action: "UPDATE", owner: "core", reason: `repo ${repoId} base branch`, desiredContent,
  }] });
  deps.out(`Updated ${repoId}. Branch creation remains local and occurs only during Requirements.`);
  return 0;
}

export function runIntegrationListCommand(cwd: string, filter: string | undefined, deps: Pick<Deps, "out">): number {
  const { ctx, project, local } = readState(cwd);
  const query = filter?.trim().toLocaleLowerCase("en-US") ?? "";
  const selected = new Set(Object.keys(project.integrations?.connections ?? {}));
  const rows = Object.entries<any>(ctx.integrationProviders)
    .filter(([id, entry]) => !query || [
      id, entry.display_name, entry.purpose, ...(entry.capabilities ?? []),
    ].filter(Boolean).join(" ").toLocaleLowerCase("en-US").includes(query))
    .map(([id, entry]) => ({
      id, name: entry.display_name ?? id, purpose: entry.purpose ?? "—",
      capabilities: (entry.capabilities ?? []).join(", "),
      selected: selected.has(id) ? "Yes" : "No",
      nativeStatus: selected.has(id)
        ? [...new Set(Object.values<any>(local.integration_readiness?.[id]?.agents ?? {})
          .map((state) => state.status ?? "pending"))].join(", ") || "pending"
        : "Not selected",
    }));
  if (!rows.length) {
    deps.out("No integrations matched the catalog filter.");
    deps.out("Try another filter or run:  poimen integration list");
    return 0;
  }
  emitDataTable<any>(rows, [
    { header: "INTEGRATION", value: (row) => `${row.name} (${row.id})` },
    { header: "CAPABILITY", value: (row) => row.capabilities },
    { header: "SELECTED", value: (row) => row.selected },
    { header: "NATIVE STATUS", value: (row) => row.nativeStatus },
  ], deps.out);
  deps.out(`${rows.length} catalog integration${rows.length === 1 ? "" : "s"}.`);
  return 0;
}

export function runIntegrationStatusCommand(cwd: string, id: string | undefined, deps: Pick<Deps, "out">): number {
  const { ctx, project, local, ns } = readState(cwd);
  const selected = Object.keys(project.integrations?.connections ?? {});
  if (id && !selected.includes(id)) throw new CliError(`Integration "${id}" is not selected in this project.`);
  const ids = id ? [id] : selected;
  if (!ids.length) {
    deps.out("No integrations selected. Add one:  poimen integration add");
    return 0;
  }
  const rows = ids.flatMap((integrationId) => {
    const policy = project.integrations.connections[integrationId];
    return (policy.allowed_agents ?? []).map((agent: string) => {
      const binding = local.integration_readiness?.[integrationId]?.agents?.[agent];
      const status = binding?.status ?? "pending";
      const stale = binding?.verified_at && Date.now() - Date.parse(binding.verified_at) > 30 * 86400000;
      return {
        integration: ctx.integrationProviders[integrationId]?.display_name ?? integrationId,
        agent, selected: "Yes", native: stale ? `${status} (stale)` : status,
        next: status === "verified" && !stale
          ? "—"
          : nativeConfigCommand(ctx, ns, agent) ?? `${ns.skillPrefix}-config`,
      };
    });
  });
  emitDataTable<any>(rows, [
    { header: "INTEGRATION", value: (row) => row.integration },
    { header: "AGENT", value: (row) => row.agent },
    { header: "SELECTED", value: (row) => row.selected },
    { header: "NATIVE CONFIGURATION", value: (row) => row.native },
    { header: "NEXT ACTION", value: (row) => row.next },
  ], deps.out);
  deps.out("Status is read from non-secret agent-written local state; no native discovery was executed.");
  return 0;
}
