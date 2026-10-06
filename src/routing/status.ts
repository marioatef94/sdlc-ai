/**
 * Shared routing vocabulary. A routing STATUS describes configuration state;
 * EVIDENCE says where that state comes from. The two are always reported
 * separately: a status never implies runtime verification by itself.
 */
export type RoutingStatus =
  | "Verified"
  | "Configured"
  | "Migrated"
  | "Needs Review"
  | "Unconfigured"
  | "Invalid";

export type RouteAvailability = "Available" | "Unavailable" | "Unknown";

export interface RoutingState {
  status: RoutingStatus;
  evidence: string;
}
