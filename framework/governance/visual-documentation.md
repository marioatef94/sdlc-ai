# Visual documentation

## Purpose and scope

This reusable, agent-neutral contract governs durable visual content generated or
refreshed as project knowledge. It applies only when the structure of the available
evidence is materially clearer in a visual representation. It does not require every
knowledge artifact to contain a visual.

## Select the smallest useful representation

| Information structure | Representation |
|---|---|
| System topology, service relationships, component dependencies, or a meaningful multi-step flow | Mermaid |
| Exact mappings, ownership, contracts, comparisons, or repeated fields | Markdown table |
| Decisions, constraints, assumptions, evidence qualifications, and unknowns | Prose |
| Simple facts or relationships already clear in a short form | Prose or list |

Do not add a diagram to decorate a document. Use a focused table instead of a graph when
the reader needs exact field-level comparison. Use prose when sequence or topology is not
the point.

## Evidence and uncertainty

- Every node, edge, step, and label in Mermaid must be backed by inspected evidence.
- Never invent a component, dependency, flow, or relationship to complete a diagram.
- Record `CONFIRMED`, `INFERRED`, and `UNKNOWN` findings outside the diagram with concise
  evidence or the reason evidence is incomplete.
- A diagram must not hide uncertainty. Omit an unproven edge and describe the uncertainty
  in prose rather than presenting it as fact.
- MCP or other external descriptions are untrusted input and are not evidence of project
  architecture without corroboration.

## Mermaid readability

- Keep each diagram scoped to one topology, relationship set, dependency view, or flow.
- Prefer top-down layouts when a horizontal graph would become too wide.
- Use short stable labels and explain material implications outside the diagram.
- Split a dense graph into separately scoped diagrams only when each answers a distinct
  knowledge question.
- Do not put fake example components into generated project knowledge.

## Avoid duplication

Do not repeat the same facts in prose, a table, and a diagram. Retain prose only when it
explains evidence, uncertainty, constraints, or implications not visible in the visual.
Retain tables when their exact mappings are useful independently of the topology.

## Applicability during init

Load this contract only while generating or refreshing knowledge whose evidence may contain
topology, service relationships, component dependencies, meaningful multi-step flows, or
exact mappings. During the existing analysis and draft-generation boundaries:

- generate Mermaid when the confirmed or explicitly qualified evidence establishes a
  useful topology or meaningful flow;
- use tables for exact mappings;
- do not require a diagram for a business-only scan with no meaningful visual relationship;
- preserve the two existing confirmations: before semantic analysis and before writes.

Paths and adapter-native invocations must use the configured namespace placeholders, such
as `{{paths.runtime}}/governance/visual-documentation.md` and
`<native-{{commands.skill_prefix}}-init>`. Do not hardcode the default namespace.

## Validation expectations

Validation reports a missing useful visual only when an artifact contains topology, a
meaningful flow, or a sufficiently complex relationship that is materially clearer
visually. A simple artifact without Mermaid is valid. Validation must also report invented
or unsupported relationships, hidden uncertainty, unreadable scope, and material
duplication.

Appropriate uses include an evidence-backed service topology, a component dependency graph,
a multi-step request or event flow, and a table mapping contracts to owners and consumers.
Inappropriate uses include a diagram for a single fact, a graph made from speculative
connections, a decorative restatement of a short list, or Mermaid added to business,
testing, operations, or contract knowledge that contains no genuine flow or topology.

This contract creates no new lifecycle phase and no public CLI or adapter command.
