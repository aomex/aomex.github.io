# 版本釋出

下面列出 [aomex/aomex](https://github.com/aomex/aomex) 已經公開發布的版本。頁面會在瀏覽器裡向 GitHub 拉取發行說明，大約快取 15 分鐘。剛發版、列表還是舊內容時，等一會兒再重新整理。

<GitHubReleases />

載入失敗時，點頁面上的 **重試**，或直接開啟 [GitHub Releases](https://github.com/aomex/aomex/releases)。公司網路攔截 GitHub 的話，換一個能訪問的網路再試。倉庫還沒有公開 Release 時，頁面會提示目前沒有公開的 Release。

升級現有專案時，先看那一次釋出寫了哪些改動，再把 `package.json` 裡所有 `@aomex/` 開頭的依賴升到**同一個版本號**，然後在專案根目錄執行 `pnpm install`。只升其中一個包，啟動或型別檢查容易對不上。還沒有專案的話，從 [快速安裝](/zh-TW/starting/installation) 開始。
