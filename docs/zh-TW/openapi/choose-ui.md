---
outline: deep
---

# 怎麼選文件 UI

OpenAPI 契約生成之後，你還需要一個給人看的頁面。aomex 提供三套文件頁外掛，讀的是**同一份**契約（落盤的 `openapi.json` / YAML，或執行時 `generateOpenapi`）。差別在閱讀體驗，以及能不能在頁內試調。

三套分別是：

- [Swagger UI](https://swagger.io/tools/swagger-ui/)：老牌操作檯，能 Try it out。接入見 [Swagger UI](/zh-TW/openapi/swagger-ui)。
- [Redoc](https://redocly.com/docs/redoc)：長文說明書，**不能**頁內試調。接入見 [Redoc UI](/zh-TW/openapi/redoc-ui)。
- [Scalar](https://github.com/scalar/scalar)：閱讀和試調放在同一頁。接入見 [Scalar UI](/zh-TW/openapi/scalar-ui)。

契約怎麼生成，見 [生成OpenAPI](/zh-TW/openapi/)。本頁幫你選定一套（或幾套並存）。裝包、改字首、生產關閉，進各 UI 專頁按步驟做。還沒生成過契約時，先做 [生成OpenAPI](/zh-TW/openapi/)，否則文件頁沒有內容可讀。

## 三套差在哪

| | [Swagger UI](/zh-TW/openapi/swagger-ui) | [Redoc UI](/zh-TW/openapi/redoc-ui) | [Scalar UI](/zh-TW/openapi/scalar-ui) |
| --- | --- | --- | --- |
| 預設字首 | `/swagger` | `/redoc` | `/scalar` |
| 頁內試調 | 有（Try it out） | 沒有 | 有 |
| 閱讀體驗 | 偏操作檯，欄位密 | 左側導航、長文友好 | 現代排版，讀和調兼顧 |
| 典型讀者 | 開發、QA 聯調 | 產品、對接方、交接文件 | 既要讀又要隨手打介面 |
| 包名 | `@aomex/swagger-ui` | `@aomex/redoc-ui` | `@aomex/scalar-ui` |
| 官方入口 | [Swagger UI](https://swagger.io/tools/swagger-ui/) | [Redoc](https://redocly.com/docs/redoc) | [Scalar](https://github.com/scalar/scalar) |

三套都是普通 Web 中介軟體：掛上就出頁面，不改變業務路由上 `ctx` 的型別。全站開了 [響應體套殼](/zh-TW/web/envelope) 時，文件頁會跳過套殼。

## 按你現在要做的事來選

| 你現在在幹嘛 | 優先選 | 原因 |
| --- | --- | --- |
| 本機 / 內網點開就調介面 | Swagger 或 Scalar | 頁內能發真實請求。團隊熟 Try it out 就 Swagger；想要更新一點的介面就 Scalar |
| 給對接方一份說明書網址 | Redoc | 長文、欄位摺疊更清爽。對方不能在頁裡試調 |
| 對外列印或滾動閱讀的 API 說明 | Redoc | 閱讀體驗更好 |
| 新人先讀再試 | Scalar，或 Redoc + Swagger 並存 | 一套頁裡讀完再試；或把「讀」和「調」拆成兩個連結 |
| 舊專案同事只會 Swagger | 繼續 Swagger | 不必為了換皮推倒重來 |
| 產品要讀、研發要調 | 並存，字首分開 | 同一份契約喂多套 UI |

拿不準時：開發期先掛 **Scalar** 或 **Swagger** 之一就能幹活；對外說明再加 **Redoc**。沒有必須三選一——契約只有一份。腳手架預設掛 Scalar。

## 先掛一套看效果

選定之後，到對應專頁從安裝做到開啟瀏覽器。這裡用 Scalar 走一遍最短路徑，確認「掛上就能開啟」。

在專案根目錄：

```bash
pnpm add @aomex/scalar-ui
```

確認專案根已有 `openapi.json`（沒有就先 `pnpm aomex openapi`）。開啟 `src/web.ts`：

```typescript
import { scalarUI } from '@aomex/scalar-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

```bash
pnpm start
```

瀏覽器開啟 [http://localhost:3000/scalar](http://localhost:3000/scalar)。能看到介面列表，就說明契約已經被 UI 讀到了。然後到 [Scalar UI](/zh-TW/openapi/scalar-ui) 把字首改成隨機串，並按環境加上 `enable`。

換成 Swagger 或 Redoc 時，把包裝成 `@aomex/swagger-ui` / `@aomex/redoc-ui`，開啟 `/swagger` 或 `/redoc`。完整步驟仍以各專頁為準。

## 試調和閱讀不是同一件事

**頁內試調**指：在瀏覽器裡填引數、帶鑑權、打到真實（或閘道器後的）服務。Swagger 與 Scalar 有；Redoc **沒有**。

```typescript
mount: [
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718',
  }),
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  routers('./src/routers'),
],
```

::: warning
不要讓 QA 或對接方把 Redoc 當成能點 Try it out 的 Swagger。連結發錯時，對方只能讀不能調，會誤以為介面壞了。
:::

另外幾件容易配錯的事：

- 文件 UI **不是**鑑權方案。公網暴露等於交出 API 地圖；能試調的還會交出試調入口。
- 預設 `/swagger`、`/redoc`、`/scalar` 很好猜。`uriPrefix` 建議帶隨機串，並配合 `enable`、內網或閘道器。細則見各 UI 專頁。
- 動態 `openapi: () => { return generateOpenapi(...) }` 必須傳入與線上一致的 `app`，鑑權和套殼才不會和真環境兩套。

## 同站並存

三套（或任意兩套）可以掛在同一個 `WebApp` 上。**字首必須分開**，契約可以共用一個檔案。

先按需要安裝對應的包，再改 `src/web.ts` 的 `mount`：

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { redocUI } from '@aomex/redoc-ui';
import { scalarUI } from '@aomex/scalar-ui';

mount: [ // [!code focus:13]
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718',
  }),
  scalarUI({
    openapi: './openapi.json',
    uriPrefix: '/scalar-9f8e7d6c5b4a3210',
  }),
  routers('./src/routers'),
],
```

`pnpm start` 後分別開啟三個字首。三頁都應能列出同一批介面。兩個外掛寫成同一個 `uriPrefix` 時，後掛上的會搶路由。

生產只對內網開放、或按 IP / token 開關時，三套的 `enable` 可以寫成同一套判斷（複製或抽成函式），避免漏關其中一套。

## 契約從哪來

| 契約從哪來 | 適合 UI 怎麼讀 |
| --- | --- |
| CI 執行 `pnpm aomex openapi` 落盤 | 三套都寫 `openapi: './openapi.json'`（或 yaml）。改路由後記得重新落盤 |
| 執行時 `generateOpenapi` | `openapi: () => { return generateOpenapi({ routers, app, docs }); }`。省檔案，必須傳同一份 `app` |
| 只給對接方靜態站 | 往往只要 Redoc + 落盤檔案；試調入口放內網 |

文件站每次開啟都掃全站路由會費 CPU。生產對外頁多數用**落盤 + UI 讀檔案**；開發期用動態生成更省事。完整落盤流程見 [生成OpenAPI](/zh-TW/openapi/)。

## 選定之後

| 問題 | 答案 |
| --- | --- |
| 只要一個、要能試調 | Scalar 或 Swagger |
| 只要一個、只要好看的說明書 | Redoc |
| 產品讀、研發調 | Redoc +（Swagger 或 Scalar） |
| 團隊已有 Swagger 書籤或錄屏 | 先別換，加 Redoc / Scalar 即可 |
| 擔心公網被掃 | 隨機 `uriPrefix` + `enable`，三套同樣處理 |

裝好之後的配置、生產 `enable`、隨機字首示例：

- [Swagger UI](/zh-TW/openapi/swagger-ui)
- [Redoc UI](/zh-TW/openapi/redoc-ui)
- [Scalar UI](/zh-TW/openapi/scalar-ui)

分組和長說明見 [Tags 分組](/zh-TW/openapi/tags) · [Markdown 文案](/zh-TW/openapi/markdown)。
