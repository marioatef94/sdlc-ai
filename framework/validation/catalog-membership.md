---
scope: framework
status: draft
owner_role: engineering-governance-owner
version: 0.1.0
load: skill
---

# Cross-Catalog Semantic Validation Contract (catalog membership)

JSON Schema cannot import identifier sets from the YAML catalogs, so the schemas under
`{{paths.runtime}}/schemas/` validate **shape and syntax only**: a kebab-case key pattern such as
`^[a-z][a-z0-9-]*$` never proves that an identifier exists in a catalog. Catalog
membership is a **mandatory semantic validation layer** (layer 3 of
`{{paths.runtime}}/validation/README.md`) that every future Poimen validator (CLI, conformance
harness) MUST implement in addition to schema validation.

Machine-readable registry: `{{paths.runtime}}/validation/catalog-membership.yaml`.

## Rules (binding)

1. Every check in the registry is mandatory: a document that passes its JSON Schema but
   references an identifier absent from the governing catalog **fails Poimen
   validation**.
2. Regex/pattern validation in a schema must never be described as proving catalog
   membership; schema descriptions state where membership is actually enforced.
3. Failure reporting names the document, the path, the offending identifier, and the
   governing catalog. Unknown identifiers are rejected, never silently ignored or
   auto-created.
4. Checks that target future generated documents (`{{paths.project}}/**`,
   `{{paths.local}}/**`) run only when those documents exist (after configuration);
   checks that target `.poimen/**` files run at framework-source stage.
5. Adding a catalog entry never auto-enables anything; removing a catalog entry makes
   documents referencing it fail validation until a human resolves the reference.
6. Conformance coverage: `.poimen/conformance/schema-and-static.md` (catalog-membership
   cases) specifies the rejection scenarios; no check is claimed executable until a
   validator exists.

## Check semantics

Each registry entry declares:

```yaml
id: ""               # stable check id
document: ""         # the document whose values are checked (may be a glob)
value_path: ""       # where the checked identifiers appear
                     #   <key>  = every map key at that position
                     #   []     = every array element
allowed_catalog: ""  # the catalog that owns the identifier set
allowed_path: ""     # where valid identifiers live in that catalog
                     #   (allowed_values may replace allowed_catalog/allowed_path
                     #    when the identifier set is defined in governance prose)
kind: ""             # membership | reference-resolution
```

`membership` checks compare identifiers against a catalog identifier set.
`reference-resolution` checks require a referenced path to resolve to an existing
framework file.

Tasks artifact checks resolve requirement IDs against `requirements.md`, workstream IDs
against `plan.md`, and dependency IDs against the same `tasks.md`. The semantic validator
also rejects duplicate task/acceptance IDs, self-dependencies, and dependency cycles;
JSON Schema patterns alone do not prove those relationships.
