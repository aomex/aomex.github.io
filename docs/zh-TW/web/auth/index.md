---
outline: deep
---

# 身份認證

介面收到請求時，往往要先弄清兩件事：**認證**是確認「這個請求是誰發的」，**授權**是確認「這個人能不能做這件事」。沒登入或憑證無效時，一般回 **401**（去登入）；人已經認出來了，但角色或許可權不夠，一般回 **403**（換賬號或找管理員）。

`@aomex/auth` 把幾種常見取證方式收進同一個 `Auth` 例項。路由上掛 `authenticate`（驗身份）和 `authorize`（卡許可權），業務裡用 `ctx.auth` 讀已經認出來的身份。本頁幫你按客戶端型別選出該用哪一套；選定之後開啟對應專頁，從安裝做到用 curl 或瀏覽器驗通。專案還不能 `pnpm start` 時，先看 [快速安裝](/zh-TW/starting/installation)。路由怎麼寫、怎麼掛到應用上，見 [介面路由](/zh-TW/web/router)。

## 按客戶端選一套策略

不同客戶端「把憑證放在哪」不一樣。先對號入座，再開啟專頁：

| 你的客戶端長什麼樣 | 用哪套 | 憑證通常放哪 | 服務端要多做什麼 |
| --- | --- | --- | --- |
| 手機 App、前後端分離 SPA、服務端自己發一串隨機 token | [Bearer](/zh-TW/web/auth/auth-bearer-strategy) | 請求頭 `Authorization: Bearer <token>` | 服務端存 token → 使用者，隨時能作廢 |
| 瀏覽器管理臺、同站或可信前端，希望 Cookie 自動帶上 | [Session](/zh-TW/web/auth/auth-session-strategy) | HttpOnly Cookie 裡的 `sessionId` | 使用者資料在快取裡，退出就刪 |
| 開放平臺、合作方指令碼、機器調機器 | [API Key](/zh-TW/web/auth/auth-api-key-strategy) | 請求頭 `x-api-key`（裸金鑰） | 一把鑰匙對應一個應用身份 |
| 希望閘道器或服務自己驗籤、少查庫 | [JWT](/zh-TW/web/auth/auth-jwt-strategy) | 同樣常放 `Authorization: Bearer <jwt>` | 令牌自帶宣告，吊銷要另做功課 |
| 使用者點「用 Google / GitHub 登入」 | [OAuth2 客戶端](/zh-TW/web/auth/oauth2-client) | 跳到對方授權頁，回撥後再由你簽發上面幾套之一 | 本包**不是** Auth 策略 |

同一專案可以同時註冊多套，例如使用者介面走 Bearer、開放平臺走 API Key。這時 `Auth` 裡的策略名要和 `authenticate('bearer')` 對上，並且拆成不同的 Router 字首，避免一組介面混用兩種憑證。

第三方登入只負責從對方那裡認出這個人。回撥成功後，你仍然要自己簽發 Bearer / JWT，或呼叫 Session 的 `login`。之後業務介面繼續走 `authenticate`。註冊、找回密碼用的簡訊或郵箱驗證碼，不是登入策略本身，見 [一次性驗證碼挑戰](/zh-TW/web/security/otp-challenge)。

## 各策略對應的包

按你選中的策略，在**專案根目錄**執行。專頁裡會再寫一遍完整命令。

```bash
pnpm add @aomex/auth
# JWT 另裝：
# pnpm add @aomex/auth-jwt-strategy
# Session 還要快取（跨域 Cookie 再加 CORS / CSRF）：
# pnpm add @aomex/cache
# pnpm add @aomex/cors @aomex/csrf
# 第三方授權碼登入：
# pnpm add @aomex/oauth2-client @aomex/cache
```

`@aomex/auth` 已經帶上 Bearer、Session、API Key 三套，用子路徑匯入：`@aomex/auth/bearer`、`@aomex/auth/session`、`@aomex/auth/api-key`。JWT 是單獨的包 `@aomex/auth-jwt-strategy`。

## 登記策略，再掛到路由上

`Auth` 是策略登記處：你把各策略放進 `strategies`，鍵名就是後面要用的名字。`authenticate('bearer')` 返回一箇中間件——**mount 就是把中介軟體或路由掛到應用上**。驗過身份後，`ctx.auth.bearer` 裡才有資料。

登入介面本身不要掛 `authenticate`：這時使用者還沒有憑證，掛了會永遠 401。登入成功後，在 action 裡用 `auth.strategy('名字')` 取出策略例項，再簽發 token、或呼叫 Session 的 `login`。

一整組介面都要先登入時，把 `authenticate` 掛在 Router 上：

```typescript
const router = new Router({
  prefix: '/api',
  mount: [auth.authenticate('bearer')],
});
```

某一條還要更高角色時，再掛 `authorize`。第二個引數的型別，來自你在該策略裡寫的 `onAuthorize`（數字、許可權碼都可以）。沒寫 `onAuthorize` 卻掛了 `authorize`，會得到 **403**。

同一條路由要先登入再卡許可權時，可以鏈式寫，少掛一次中介軟體：

```typescript
router.post('/admin/reboot', {
  mount: [auth.authenticate('bearer').authorize(99)], // [!code highlight]
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

只掛 `authorize`、忘了先 `authenticate` 時，執行時不會像型別那樣幫你兜底——身份還沒寫進 `ctx.auth`，許可權檢查會對不上。優先用上面的鏈式寫法，或先 `authenticate` 再 `authorize`。

上面兩段是掛載示意。完整可貼上的登入、鑑權、curl 驗證，在各專頁裡。

## 公開介面單獨放

| 掛在哪 | 適合 |
| --- | --- |
| `Router.mount` | 這一組介面全部要登入 |
| 單條路由的 `mount` | 個別公開或更嚴的授權；和公開介面寫在同一檔案時 |
| `WebApp.mount` | 幾乎整站都要登入；健康檢查要另開不鑑權的 Router |

公開介面不要硬擠進已鑑權的 Router。單獨一個不帶 `authenticate` 的 Router，比到處 skip 好維護。重複出現的 `authorize(...)` 可以抽成常量。健康檢查不想走鑑權時，也可以給中介軟體掛 `.skip`，見 [中介軟體](/zh-TW/core/middleware)。

未登入用 **401**，已登入但許可權不夠用 **403**，不要混成同一種語義。生成 [OpenAPI](/zh-TW/openapi/) 時，把與線上同一份 `WebApp` 傳給 `generateOpenapi({ app })`，文件裡的 security 才會對得上真實掛載。掛了 `authenticate` 的操作會自動帶上 **401**；再掛 `authorize` 時補 **403**。若外層已有 [錯誤格式](/zh-TW/web/errors)，錯誤形狀跟全域性信封對齊；沒有則用標準狀態文案。路由上若已經手寫了同一狀態的 `response()`，不會被覆蓋。

協議很特殊、現成策略套不上時，再看 [自定義鑑權策略](/zh-TW/advanced/auth-strategy)。Cookie 會話請直接用 Session，不要自己重寫一套。
