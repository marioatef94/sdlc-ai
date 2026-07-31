import { emitDataTable } from "../data-table.js";
import { count } from "../prompt-theme.js";
import { repoTypeChoices } from "../../workspace/repo-registration.js";

export function repoTypeLabel(value: unknown): string {
  return repoTypeChoices.find((choice) => choice.value === value)?.label ?? "Other/unspecified";
}

export function renderRepoTable(repos: any[], local: any, out: (line: string) => void): void {
  emitDataTable(repos.map((repo: any) => ({
    id: String(repo.id),
    name: String(repo.display_name ?? repo.id),
    type: repoTypeLabel(repo.classification?.repo_type),
    placement: String(repo.knowledge?.placement_policy ?? "Unknown"),
    binding: local?.repo_connections?.[repo.id]?.path ? "Available" : "Missing",
    status: repo.enabled === false ? "Disabled" : String(repo.knowledge?.initialization_status ?? "Registered"),
  })), [
    { header: "REPO ID", value: (row) => row.id },
    { header: "NAME", value: (row) => row.name },
    { header: "TYPE", value: (row) => row.type },
    { header: "PLACEMENT", value: (row) => row.placement },
    { header: "BINDING", value: (row) => row.binding },
    { header: "STATUS", value: (row) => row.status },
  ], out);
}

/** Repo collection with count line and an explicit empty state. */
export function renderReposSection(repos: any[], local: any, out: (line: string) => void): void {
  if (repos.length === 0) {
    out("No repos registered.");
    out("Add repos:  poimen config --manage-repos");
    return;
  }
  renderRepoTable(repos, local, out);
  out("");
  out(count(repos.length, "repo"));
}
