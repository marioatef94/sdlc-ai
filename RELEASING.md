# Releasing Poimen to npm

Publishing is always a human decision. Nothing in this repository publishes on push,
merge or tag. This guide is for maintainers.

## One-time setup

1. Create (or claim) the `poimen` package name on [npmjs.com](https://www.npmjs.com/).
   The name was unclaimed on 2026-11-29.
2. Enable two-factor authentication on the npm account that owns the package.
3. In GitHub → Settings → Environments, create an environment named `npm-publish`
   (this is a manual step; the workflow cannot create it). Add yourself as a
   **required reviewer**, and under **Deployment branches and tags** restrict it to
   `main` and release tags. Every publish run then waits for your approval.
4. Configure npm Trusted Publishing. On npmjs.com → package → Settings →
   Trusted Publisher, add GitHub Actions with this repository, the workflow file
   `release.yml` **and the environment name `npm-publish`**. The environment binding
   means only the approved `publish` job can publish. No token is stored anywhere.
   (The workflow has no `NPM_TOKEN` fallback; publication requires trusted publishing.)

## How the release workflow is split

The **Release to npm** workflow has two jobs so that code from the selected ref never
runs with publishing rights:

- `verify` has `contents: read` only (no `id-token`). It checks out the selected ref,
  runs `npm ci` and `npm test`, packs one tarball with `npm pack`, runs
  `scripts/package-smoke.mjs` against that exact tarball (`POIMEN_PACKAGE_TARBALL`),
  and uploads the tarball as the `poimen-tarball` artifact.
- `publish` needs `verify`, runs only when **dry run** is unchecked and the workflow
  was dispatched from `main` or a tag, and uses the protected `npm-publish`
  environment with `id-token: write` and `contents: read` only. It does not check out
  or install repository code; it downloads the verified tarball and runs
  `npm publish <tarball> --provenance --access public --tag beta --ignore-scripts`.
  The bytes published are the bytes that passed the smoke test.

The repository must be public for npm provenance to link back to it.

## Every release

1. Update `version` in `package.json` (the CLI reads its version from there) and
   move the `Unreleased` section of `CHANGELOG.md` under the new version.
2. Run locally:

   ```bash
   npm ci
   ```

   ```bash
   npm run build && npm test && npm run test:package
   ```

3. Merge to `dev`, confirm that CI is green on Linux, macOS and Windows.
4. GitHub → Actions → **Release to npm** → Run workflow with **dry run** checked
   (only the `verify` job runs). Review the packed tarball and smoke-test result.
5. Run it again from `main` (or a release tag) with **dry run** unchecked, then
   approve the `npm-publish` environment when prompted.
6. Check the install from a clean folder:

   ```bash
   npx poimen@beta --version
   ```
7. After the **first** publish only: in `README.md`, replace the "install from source" steps
   with the commented `npm-install` block. `CONTRIBUTING.md` already covers building from source.

Pre-1.0 versions are published under the `beta` dist-tag (see `publishConfig`), so
`npm install poimen` does not pick them up by accident. Use `npm install poimen@beta`.

## Publishing from a maintainer machine (when GitHub Actions is unavailable)

The release workflow is the preferred path because it adds npm provenance. When GitHub
Actions cannot run (for example, on an account without Actions minutes), publish the same
way by hand: verify, pack one tarball, smoke-test **that** tarball, then publish it with
package scripts disabled. Provenance is not available from a local publish.

1. Start from a clean checkout of the commit you are releasing:

   ```bash
   git status --porcelain
   ```

   It must print nothing.

2. Install, build and run every check (Linux too, if you can: see `TEST-AND-CI-RESULTS.md`):

   ```bash
   npm ci && npm run build && npm test
   ```

3. Pack once and smoke-test the exact tarball:

   ```bash
   npm pack
   ```

   ```bash
   POIMEN_PACKAGE_TARBALL=./poimen-0.1.0-beta.1.tgz npm run test:package
   ```

4. Record the checksum, then sign in to npm (2FA) and publish that tarball:

   ```bash
   shasum -a 256 poimen-0.1.0-beta.1.tgz
   ```

   ```bash
   npm login
   ```

   ```bash
   npm publish ./poimen-0.1.0-beta.1.tgz --ignore-scripts --access public --tag beta
   ```

5. Check the published package from a clean folder:

   ```bash
   npx poimen@beta --version
   ```

## Rolling back

npm does not allow re-publishing a version number.

- Bad release: point users back to the previous version and deprecate the bad one:

  ```bash
  npm dist-tag add poimen@<previous-version> beta
  ```

  ```bash
  npm deprecate poimen@<bad-version> "Broken release; use <previous-version>"
  ```

- `npm unpublish` is only possible within 72 hours and only if nothing depends on the
  version. Prefer deprecation.
- Fix forward with a new patch version.
