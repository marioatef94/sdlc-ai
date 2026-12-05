export interface TableColumn<Row> {
  header: string;
  value(row: Row): string;
}

export interface DataTableOptions {
  width?: number;
  narrowAt?: number;
  emptyMessage?: string;
  maxCellWidth?: number;
}

export const TABLE_HEADERS = {
  workspace: ["WORKSPACE", "ROLE", "CONTROL REPO", "STATUS"],
  repos: ["REPO ID", "NAME", "TYPE", "PLACEMENT", "BINDING", "STATUS"],
  agents: ["AI CODING AGENT", "ENABLED", "AVAILABILITY", "VERIFICATION"],
  integrations: ["INTEGRATION", "CAPABILITY", "SELECTED", "NATIVE STATUS"],
  integrationReview: ["INTEGRATION", "ACTIVATION", "ACCESS", "AGENTS", "STATUS"],
  models: ["AI CODING AGENT", "CAPABILITY", "MODEL", "STATUS"],
  mutations: ["ACTION", "SCOPE", "PATH", "REASON"],
  validation: ["CHECK", "STATUS", "DETAIL"],
  handoff: ["AI CODING AGENT", "COMMAND", "PENDING ITEMS"],
  diagnostics: ["FIELD", "DETAIL"],
  actions: ["ACTION", "COMMAND", "REASON"],
  artifactReview: ["SECTION", "STATUS", "FINDINGS", "EVIDENCE"],
} as const;

const FREE_TEXT_HEADERS = new Set(["REASON", "DETAIL", "PATH", "FINDINGS", "EVIDENCE", "PENDING ITEMS"]);

export type OutputMode = "tty" | "plain" | "redirected" | "json" | "yaml";

export function detectOutputMode(
  format: "table" | "json" | "yaml" = "table",
  env: NodeJS.ProcessEnv = process.env,
  isTty = Boolean(process.stdout.isTTY),
): OutputMode {
  if (format === "json" || format === "yaml") return format;
  if (!isTty) return "redirected";
  if (env.POIMEN_PLAIN === "1" || env.TERM === "dumb" || env.CI) return "plain";
  return "tty";
}

export function renderDataTable<Row>(
  rows: readonly Row[],
  columns: readonly TableColumn<Row>[],
  options: DataTableOptions = {},
): string[] {
  if (!rows.length) return [options.emptyMessage ?? "No results."];
  const width = options.width ?? process.stdout.columns ?? 80;
  if (width < (options.narrowAt ?? 64)) return renderVertical(rows, columns);
  const gap = 4 * Math.max(0, columns.length - 1);
  const available = Math.max(columns.length * 8, width - gap);
  const natural = columns.map((column) =>
    Math.max(column.header.length, ...rows.map((row) => column.value(row).length)));
  const maxCell = options.maxCellWidth ?? Math.max(12, Math.floor(available / columns.length));
  // Identifiers, commands and statuses are never truncated (users need them verbatim);
  // only descriptive columns shrink to the available width.
  const widths = natural.map((value, index) =>
    Math.max(columns[index]!.header.length, options.maxCellWidth !== undefined || FREE_TEXT_HEADERS.has(columns[index]!.header) ? Math.min(value, maxCell) : value));
  const line = (values: readonly string[]) => values
    .map((value, index) => truncate(value || "—", widths[index]!).padEnd(widths[index]!))
    .join("    ").trimEnd();
  return [
    line(columns.map((column) => column.header)),
    ...rows.map((row) => line(columns.map((column) => column.value(row)))),
  ];
}

export function emitDataTable<Row>(
  rows: readonly Row[],
  columns: readonly TableColumn<Row>[],
  out: (line: string) => void,
  options?: DataTableOptions,
): void {
  renderDataTable(rows, columns, options).forEach(out);
}

export const renderSummaryTable = renderDataTable;
export const renderStatusTable = renderDataTable;
export const renderMutationTable = renderDataTable;
export const renderValidationTable = renderDataTable;
export const renderDiagnosticTable = renderDataTable;
export const renderActionTable = renderDataTable;

export function renderChoiceTable<Row>(
  rows: readonly Row[],
  columns: readonly TableColumn<Row>[],
): Array<{ value: Row; name: string }> {
  const widths = columns.map((column) =>
    Math.max(column.header.length, ...rows.map((row) => column.value(row).length)));
  return rows.map((row) => ({
    value: row,
    name: columns.map((column, index) => column.value(row).padEnd(widths[index]!)).join("  ").trimEnd(),
  }));
}

export function renderEmptyState(message: string, action?: string): string[] {
  return [message, ...(action ? [action] : [])];
}

export function renderDetailDisclosure(summary: string, details: readonly string[], expanded = false): string[] {
  return expanded ? [summary, ...details.map((detail) => `  ${detail}`)] : [summary];
}

function truncate(value: string, width: number): string {
  if (value.length <= width) return value;
  return width <= 3 ? value.slice(0, width) : `${value.slice(0, width - 1)}…`;
}

function renderVertical<Row>(rows: readonly Row[], columns: readonly TableColumn<Row>[]): string[] {
  const labelWidth = Math.max(...columns.map((column) => column.header.length));
  return rows.flatMap((row, index) => [
    ...(index ? [""] : []),
    ...columns.map((column) => `${column.header.padEnd(labelWidth)}  ${column.value(row) || "—"}`),
  ]);
}
