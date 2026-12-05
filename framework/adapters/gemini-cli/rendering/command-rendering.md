---
adapter: gemini-cli
renderer: command-rendering
status: draft
---

Render `.gemini/commands/<namespace>-*.toml` project commands. Commands treat the
corresponding portable skill as a thin launcher, load the runtime workflow as the
authoritative contract, and execute no shell command merely to load context.
