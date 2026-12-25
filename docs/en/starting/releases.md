# Releases

The list below is every version already published on [aomex/aomex](https://github.com/aomex/aomex). The page fetches release notes from GitHub in the browser and caches them for about 15 minutes. If you just shipped a version and the list is still old, wait a moment and refresh.

<GitHubReleases />

If loading fails, click **Retry** on the page, or open [GitHub Releases](https://github.com/aomex/aomex/releases) directly. If a corporate network blocks GitHub, try again on a network that can reach it. When the repository has no public Release yet, the page says there are no public Releases.

When you upgrade an existing project, read what that release changed, then bump every `@aomex/` dependency in `package.json` to the **same version**, and run `pnpm install` in the project root. Upgrading only one package often leaves startup or type checking out of sync. If you do not have a project yet, start from [Quick install](/en/starting/installation).
