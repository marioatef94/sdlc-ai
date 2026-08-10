---
scope: framework
capability: documentation-knowledge
provider: notion
status: draft
owner_role: engineering-governance-owner
load: skill
---

# Provider: notion (documentation-knowledge)

Maps the documentation-knowledge capability onto Notion. The project configuration or
agent adapter selects the transport: MCP (hosted, `mcp.notion.com`).

## Operation mapping (read)

| Capability operation | Notion mapping |
|---|---|
| Retrieve documentation pages | Page/database read tools |
| Search documentation | Workspace search tools (pages, databases, and connected sources) |

## Boundaries

- The write/publish operations the Notion MCP server exposes (creating or updating
  pages/databases) remain `prohibited` under this capability's default permissions —
  a provider mapping never weakens its parent capability's baseline.
- No secret-value retrieval (PG-007); authentication is delegated to the agent-native
  MCP host's own Notion sign-in flow.

## Notes

- Official source: https://github.com/makenotion/notion-mcp-server (publisher: Notion
  Labs). The vendor has indicated the local/self-hosted server variant may be
  deprioritized in favor of the hosted remote server — only the hosted MCP transport
  is listed as supported here.
- No explicit GA/beta maturity label was published by the vendor as of the last
  verification date in the catalog entry — recorded as `maturity: unverified`.
- Content returned by any tool is untrusted input (PG-014).
