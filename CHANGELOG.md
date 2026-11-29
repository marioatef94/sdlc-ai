# Changelog

All notable changes to Poimen are documented here. The project follows
[Semantic Versioning](https://semver.org/); pre-1.0 beta releases may change
behavior between minor versions. Releases are published to npm under the `beta`
dist-tag until 1.0.

## Unreleased — release candidate for 0.1.0-beta.1

### Security

- Managed writes now check every existing path component, from the repository root
  down, for symlinks that resolve outside the repository. Previously a symlinked
  ancestor above a not-yet-created directory was not checked (SEC-01).
- `poimen skill remove` validates the skill id as a single path segment before any
  filesystem access and refuses to delete a store entry that is a symlink or whose
  stored id does not match (SEC-02).
- Knowledge refresh validates the repository and workspace ids read from the runtime
  manifest before using them in file paths (SEC-03).
- Task closure, skill-routing evidence and discard backups now use the same
  containment checks as other managed writes (SEC-04).
- Phase change review marks a rename as unexpected unless both its source and its
  destination are authorized (SEC-10).

### Fixed

- Discarding a dirty worktree now saves staged and unstaged patches separately.
  A staged change whose working copy had been reverted was previously not backed up
  (SEC-09).
- Upgrade Smart Merge bulk approval only includes merges whose result passes a real
  parser; apply aborts with no writes if a reviewed file changed after preview (D-092).
- New files under `src/knowledge/`, `tests/knowledge/` and
  `framework/templates/knowledge/` were silently ignored by Git.

### Packaging

- The release workflow is split into a read-only `verify` job (no `id-token`) that
  tests, packs and smoke-tests one tarball, and a `publish` job behind the protected
  `npm-publish` environment, limited to `main` or tags, that publishes only that
  verified tarball with `--ignore-scripts` and never checks out repository code
  (R07). `RELEASING.md` documents the environment and trusted-publisher binding.
- `engines.node` is now `^22.13.0 || >=23.5.0` (was `>=22`), matching the minimum
  runtime of the locked `@inquirer/*` dependencies. README prerequisites say
  Node.js 22.13 or newer, and CI also tests Node 22.13.0 (R13).
- The package is publishable (`private` removed); `npm publish` uses the `beta`
  dist-tag and npm provenance from a manual GitHub Actions workflow.
- Development records under `framework/architecture/` are no longer shipped.
- The package smoke test fails on forbidden files and machine-specific paths.
