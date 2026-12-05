import { emitDataTable } from "../data-table.js";

/** One fact per cell: enabled, availability, and verification stay separate columns. */
export interface AgentViewRow {
  product: string;
  enabled: boolean;
  available: boolean;
  verificationStatus?: "passed" | "failed" | "pending";
}

export function verificationLabel(status: AgentViewRow["verificationStatus"]): string {
  if (status === "passed") return "CLI detected";
  if (status === "failed") return "Failed";
  return "Pending";
}

export function renderAgentsTable(rows: readonly AgentViewRow[], out: (line: string) => void): void {
  emitDataTable(rows, [
    { header: "AI CODING AGENT", value: (row) => row.product },
    { header: "ENABLED", value: (row) => row.enabled ? "Yes" : "No" },
    { header: "AVAILABILITY", value: (row) => row.available ? "Available" : "Not detected" },
    { header: "VERIFICATION", value: (row) => verificationLabel(row.verificationStatus) },
  ], out);
}
