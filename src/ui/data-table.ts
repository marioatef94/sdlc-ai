export interface TableColumn<Row> {
  header: string;
  value(row: Row): string;
}

export interface DataTableOptions {
  width?: number;
  narrowAt?: number;
}

export const TABLE_HEADERS = {
  repos: ["REPO ID", "NAME", "TYPE", "BINDING"],
  agents: ["AI CODING AGENT", "STATUS", "AVAILABILITY"],
  workspace: ["WORKSPACE ID", "ROLE", "NAMESPACE"],
  integrations: ["CAPABILITY", "PROVIDER", "AGENTS", "STATUS"],
  mcpReadiness: ["MCP", "STATUS", "RECOMMENDATION", "REASON"],
  models: ["AI CODING AGENT", "CAPABILITY", "RESOLVED MODEL", "REASON"],
  mutations: ["ACTION", "SCOPE", "PATH", "REASON"],
  validation: ["CHECK", "STATUS", "DETAIL"],
  handoff: ["AI CODING AGENT", "COMMAND", "STATUS"],
} as const;

export function renderDataTable<Row>(
  rows: readonly Row[],
  columns: readonly TableColumn<Row>[],
  options: DataTableOptions = {},
): string[] {
  const width = options.width ?? process.stdout.columns ?? 80;
  const narrowAt = options.narrowAt ?? 64;
  if (width < narrowAt) return renderVertical(rows, columns);

  const widths = columns.map((column) =>
    Math.max(column.header.length, ...rows.map((row) => column.value(row).length)),
  );
  const line = (values: readonly string[]) =>
    values.map((value, index) => value.padEnd(widths[index]!)).join("    ").trimEnd();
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

function renderVertical<Row>(rows: readonly Row[], columns: readonly TableColumn<Row>[]): string[] {
  const labelWidth = Math.max(...columns.map((column) => column.header.length));
  return rows.flatMap((row, index) => [
    ...(index ? [""] : []),
    ...columns.map((column) => `${column.header.padEnd(labelWidth)}  ${column.value(row) || "—"}`),
  ]);
}
