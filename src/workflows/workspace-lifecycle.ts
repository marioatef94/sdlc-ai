/** The router accepts only catalog-backed lifecycle and preparation entries. */
export const WORKSPACE_LIFECYCLE_COMMANDS = [
  "config", "workspace-knowledge", "knowledge-approve", "refresh-knowledge",
  "requirements", "analysis", "clarification", "plan", "tasks",
  "implementation", "testing", "reviewer", "approve",
] as const;

export type WorkspaceLifecycleCommand = typeof WORKSPACE_LIFECYCLE_COMMANDS[number];
export interface WorkspaceLifecycleRequest { command: WorkspaceLifecycleCommand; args: string[] }

export function parseWorkspaceLifecycleArgs(args: readonly string[]): WorkspaceLifecycleRequest {
  const [command, ...rest] = args;
  if (!WORKSPACE_LIFECYCLE_COMMANDS.includes(command as WorkspaceLifecycleCommand)) {
    throw new Error(`Invalid workspace-lifecycle command. Use: ${WORKSPACE_LIFECYCLE_COMMANDS.join(", ")}.`);
  }
  return { command: command as WorkspaceLifecycleCommand, args: rest };
}
