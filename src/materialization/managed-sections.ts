/**
 * Poimen-managed text sections, per framework/materialization/core.yaml
 * managed_section_markers and merge-policy.md. User content outside the
 * markers is preserved byte-for-byte.
 *
 * Marker text is namespace-dependent (managed.marker_prefix) at the target
 * file, but reusable source templates store the section boundary using the
 * literal `{{managed.marker_prefix}}` token — use TOKEN_MARKDOWN_MARKERS /
 * TOKEN_HASH_MARKERS to extract a template's managed section, then
 * renderTokens() the extracted text before comparing it against (or writing
 * it into) a real target file, which always uses the resolved ns markers
 * (see src/framework/paths.ts managedMarkers()/hashManagedMarkers()).
 */

export interface Markers {
  start: string;
  end: string;
}

export const TOKEN_MARKDOWN_MARKERS: Markers = {
  start: "<!-- {{managed.marker_prefix}}:managed:start -->",
  end: "<!-- {{managed.marker_prefix}}:managed:end -->",
};

export const TOKEN_HASH_MARKERS: Markers = {
  start: "# {{managed.marker_prefix}}:managed:start",
  end: "# {{managed.marker_prefix}}:managed:end",
};

export type SectionState =
  | { kind: "absent" }
  | { kind: "present"; section: string; before: string; after: string }
  | { kind: "malformed"; reason: string };

/** Locate the (single) managed section including its markers. */
export function findSection(text: string, m: Markers): SectionState {
  const starts = [...text.matchAll(new RegExp(escapeRe(m.start), "g"))];
  const ends = [...text.matchAll(new RegExp(escapeRe(m.end), "g"))];
  if (starts.length === 0 && ends.length === 0) return { kind: "absent" };
  if (starts.length !== 1 || ends.length !== 1) {
    return { kind: "malformed", reason: "duplicate or unpaired managed markers" };
  }
  const s = starts[0]!.index!;
  const e = ends[0]!.index! + m.end.length;
  if (e <= s) return { kind: "malformed", reason: "end marker precedes start marker" };
  return { kind: "present", section: text.slice(s, e), before: text.slice(0, s), after: text.slice(e) };
}

/** Replace only the managed section, preserving all surrounding bytes. */
export function replaceSection(text: string, m: Markers, newSection: string): string {
  const st = findSection(text, m);
  if (st.kind !== "present") throw new Error("replaceSection requires a present, well-formed section");
  return st.before + newSection + st.after;
}

/** Append the managed section to existing user content (blank-line separated). */
export function appendSection(text: string, newSection: string): string {
  const sep = text.length === 0 ? "" : text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  return text + sep + newSection + "\n";
}

/** Extract the marker-bounded section from a source template. */
export function extractTemplateSection(templateText: string, m: Markers): string {
  const st = findSection(templateText, m);
  if (st.kind !== "present") throw new Error("source template has no managed section");
  return st.section;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
