# 版本发布

下面列出 [aomex/aomex](https://github.com/aomex/aomex) 已经公开发布的版本。页面会在浏览器里向 GitHub 拉取发行说明，大约缓存 15 分钟。刚发版、列表还是旧内容时，等一会儿再刷新。

<GitHubReleases />

加载失败时，点页面上的 **重试**，或直接打开 [GitHub Releases](https://github.com/aomex/aomex/releases)。公司网络拦截 GitHub 的话，换一个能访问的网络再试。仓库还没有公开 Release 时，页面会提示目前没有公开的 Release。

升级现有项目时，先看那一次发布写了哪些改动，再把 `package.json` 里所有 `@aomex/` 开头的依赖升到**同一个版本号**，然后在项目根目录执行 `pnpm install`。只升其中一个包，启动或类型检查容易对不上。还没有项目的话，从 [快速安装](/zh/starting/installation) 开始。
