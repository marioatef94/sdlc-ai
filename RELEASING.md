# Releasing Poimen to npm

Publishing is always a human decision. Nothing in this repository publishes on push,
merge or tag. This guide is for maintainers.

## One-time setup

1. Create (or claim) the `poimen` package name on [npmjs.com](https://www.npmjs.com/).
   The name was unclaimed on 2026-11-29.
2. Enable two-factor authentication on the npm account that owns the package.
3. In GitHub → Settings → Environments, create an environment named `npm-publish`
   and add yourself as a **required reviewer**. Every publish run then waits for your
   approval.
4. Choose how the workflow authenticates:
   - **Preferred:** npm Trusted Publishing. On npmjs.com → package → Settings →
     Trusted Publisher, add GitHub Actions with this repository and the workflow file
     `release.yml`. No token is stored anywhere.
   - **Alternative:** create a granular npm access token that can only publish
     `poimen`, and save it as the `NPM_TOKEN` secret of the `npm-publish` environment.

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
4. GitHub → Actions → **Release to npm** → Run workflow with **dry run** checked.
   Review the file list printed by `npm publish --dry-run`.
5. Run it again with **dry run** unchecked, then approve the `npm-publish`
   environment when prompted.
6. Check the install from a clean folder:

   ```bash
   npx poimen@beta --version
   ```

Pre-1.0 versions are published under the `beta` dist-tag (see `publishConfig`), so
`npm install poimen` does not pick them up by accident. Use `npm install poimen@beta`.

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
