# 中介軟體

一次 HTTP 請求進來之後，往往不是立刻進你的業務函式。你可能想先記下 requestId、做跨域、打訪問日誌，等業務跑完再寫耗時。這類「請求進來時做事、後面的邏輯跑完還能收尾」的一層函式，叫**中介軟體**。

在 aomex 裡，中介軟體就是一個函式，引數是當前請求的 `ctx` 和 `next`。`next` 表示「交給後面的中介軟體和路由」。你必須呼叫它，請求才會繼續往下走；呼叫前後都可以寫自己的邏輯。後面的業務還能讀到你掛在 `ctx` 上的欄位，例如 `ctx.requestId`。

已經有能跑的 [Web 應用](/zh-TW/web/)，入口在 `src/web.ts`，並且至少有一條路由，例如 [介面路由](/zh-TW/web/router) 裡的 `/users`。腳手架專案已經依賴 `@aomex/common`。若是空手搭的，在專案根目錄執行：

```bash
pnpm add @aomex/common
```

Console 指令上的中介軟體寫法相同，只是舞臺換成 [Console 應用](/zh-TW/console/)。本頁用 Web 把步驟走通。

## 先寫一個帶 requestId 的中介軟體

在專案裡新建 `src/middleware/request-id.md.ts`（腳手架把中介軟體放在 `src/middleware/`，檔名以 `.md.ts` 結尾）。`middleware.mixin` 表示「不綁死某一種應用」，Web 和 Console 都能掛。泛型裡宣告你要往 `ctx` 上加的欄位：

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{ // [!code focus:6]
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

`crypto.randomUUID()` 是 Node 自帶的，不用另裝包。每次請求會得到一串新的 id。

後面的中介軟體和業務都靠 `await next()` 才會執行。鑑權失敗、你想截斷時可以不呼叫 `next`，但不要無意漏掉。一定要 **`await next()`**：不寫 `await` 時，後面的非同步錯誤容易變成沒人接住的 Promise，請求表現會變得很難查。

只在執行時給 `ctx` 賦值、卻不寫 `middleware.mixin<{ ... }>` 的泛型時，程式可能仍能跑，但 TypeScript 會認為 `ctx.requestId` 不存在，編輯器也不補全。改欄位名時更容易漏改。

## 掛到整個應用上

開啟 `src/web.ts`。`mount` 就是按陣列順序掛中介軟體和路由。陣列越靠前，越先接到請求；它在 `await next()` 前後都能包住後面的全部路由。CORS、全站 requestId、訪問日誌這類「每條請求都要」的事，放在 `WebApp` 的 `mount` 裡。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

全域性 `mount` 裡用中介軟體往 `ctx` 掛了欄位之後，按 [應用入口](/zh-TW/web/) 的做法做一次型別推斷，業務裡才能穩定補全：

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

然後在路由 action 裡讀這個欄位。開啟你的 `src/routers` 裡任意一條 GET，例如：

```typescript
// src/routers/user.router.ts（節選）
import { logger } from '@/services/logger.service';

router.get('/users', { // [!code focus:6]
  action: async (ctx) => {
    logger.info(`請求 ${ctx.requestId}`);
    ctx.send({ ok: true });
  },
});
```

啟動應用，請求 `/users`。跑 `src/web.ts` 的終端裡，應出現帶一串 UUID 的日誌。再請求一次，UUID 應換成新的。若 `ctx.requestId` 報型別錯誤，回頭檢查：中介軟體有沒有掛進 `mount`、有沒有寫上面的 `declare module`。

多箇中間件各自宣告的欄位，會合併到同一條 `ctx` 上。順序仍然重要：後面的中介軟體才能讀到前面掛上的欄位。把 `withRequestId` 寫在 `routers` **後面**時，路由執行時還沒有這個欄位。

`WebApp.mount` 裡還可以掛現成能力，例如 [CORS](/zh-TW/web/middleware/cors)、[訪問日誌](/zh-TW/web/middleware/access-log)。它們也是中介軟體，只是不用你自己寫函式。

## 一組 URL 共用：`Router.mount`

`/admin` 下面的介面都要先登入時，不必在每一條路由上重複掛鑑權，也不必讓整個網站的公開介面都走登入。給這個 `Router` 設 `prefix` 和 `mount`，隻影響**本檔案**註冊的路徑。

下面假定你已經按 [身份認證](/zh-TW/web/auth/) 建好了 `auth` 例項，並從 `@/middleware/auth.md` 匯出（路徑以你的專案為準）：

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({ // [!code focus:4]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ users: 0 });
  },
});
```

不帶 token 請求 `GET /admin/stats`，應得到 401。帶上合法 token 後應進入 action。同一專案裡的公開介面放到**另一個**沒有鑑權 `mount` 的 Router，不要在同一個 Router 裡給鑑權鏈掛一排跳過。

`prefix` 會加在本檔案每條路徑前面，所以上面這條的完整路徑是 `/admin/stats`。

## 只作用於一條路由

單條路由的 `mount` 只在這一條 action 之前執行。適合：只有這一條要校驗 body / query、只有這一條要更嚴的許可權、或和公開介面寫在同一個 Router 裡的例外。

日常校驗優先用現成的 `query()` / `body()`，不必每處都手寫中介軟體。`body()` 的完整說明見 [請求實體](/zh-TW/web/body)。

```typescript
// src/routers/auth.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/login', { // [!code focus:11]
  mount: [
    body({
      email: rule.email(),
      password: rule.string(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ token: 'demo-token', email: ctx.body.email });
  },
});
```

用錯誤的 JSON 提交時，應得到 422，進不了 action。欄位合法時，action 裡的 `ctx.body.email` 已是字串。漏寫路由 `mount`、只在 action 裡讀 `ctx.body` 時，型別和執行時都對不上。

三層可以同時存在：先跑 `WebApp.mount`，再跑這個 Router 的 `mount`，再跑這一條路由的 `mount`，最後才是 `action`。任何一層忘了 `await next()`，後面的層都不會執行。

## 用 skip 繞過某類請求

健康檢查不想走鑑權、測試環境想關掉訪問日誌時，不必複製一整份 `mount`。在**已經建立好的中介軟體**上鍊式呼叫 `.skip(...)`：條件為真時，這個中介軟體自己的邏輯不跑，請求直接交給後面。

可以傳函式（每個請求現算），也可以直接傳 `true` / `false`（啟動時就能定死）。

```typescript
// src/web.ts（節選）
import { httpAccessLog } from '@aomex/access-log';
import { auth } from '@/middleware/auth.md';

const authMaybe = auth.authenticate('bearer').skip((ctx) => { // [!code focus:6]
  return ctx.request.pathname === '/health';
});

const accessLogMaybe = httpAccessLog().skip(process.env['NODE_ENV'] === 'test');

mount: [
  accessLogMaybe,
  authMaybe,
  routers('./src/routers'),
],
```

請求 `/health` 時，上面的 `authMaybe` 會跳過鑑權。`NODE_ENV` 為 `test` 時，訪問日誌整層不打。臨時停用某一層也可以寫 `.skip(true)`，效果接近從 `mount` 裡拿掉，但程式碼還留著，方便改回來。

`.skip()` **不會**改型別。跳過鑑權之後，`ctx.auth` 在型別上仍像「已經登入」；action 裡要自己處理沒登入的分支。公開介面很多時，拆一個不掛鑑權的 Router，比給鑑權鏈掛一排 `skip` 更不容易漏。

`skip` 的函式若忘了 `return`，條件永遠是空，中介軟體會照常執行，健康檢查仍可能 401。

## 假定上游已經掛過：`dependsOn`

有的中介軟體自己不負責登入，但函數里要讀 `ctx.userId`，而 `userId` 是**另一個**中介軟體掛上的。你希望編輯器能補全這些欄位，又不想在這個中介軟體裡把上游再執行一遍。這時用 `middleware.dependsOn(上游)`。

`dependsOn` **隻影響型別**。執行時**不會**呼叫你傳進去的中介軟體。真正執行上游，仍然靠 `mount` 數組裡把它排在前面。

先準備會寫入 `userId` 的上游（示例用請求頭模擬，真實專案請換成鑑權結果）：

```typescript
// src/middleware/with-user.md.ts
import { middleware } from '@aomex/common';

export const withUser = middleware.mixin<{ userId: number }>(async (ctx, next) => {
  ctx.userId = Number(ctx.request.headers['x-user-id']);
  await next();
});
```

再寫依賴它的中介軟體：

```typescript
// src/middleware/load-profile.md.ts
import { middleware } from '@aomex/common';
import { withUser } from '@/middleware/with-user.md';

export const loadProfile = middleware // [!code focus:7]
  .dependsOn(withUser)
  .mixin(async (ctx, next) => {
    const userId = ctx.userId;
    ctx.send({ userId, name: 'Ada' });
    await next();
  });
```

在 `loadProfile` 的函數里，補全應能看到 `ctx.userId`。掛載時仍要把上游放在前面，否則執行時 `ctx.userId` 是空的，型別卻以為有：

```typescript
router.get('/me', {
  mount: [withUser, loadProfile], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

請求時帶上 `x-user-id: 1`。若 `loadProfile` 已經 `ctx.send`，後面的 action 可能不會按你想的再送一次；這個 demo 只為說明型別和順序。實際業務裡，中介軟體負責準備資料，action 負責最終響應，更清晰。

`dependsOn` 也可以傳工廠函式，或返回 Promise 的工廠。工廠同樣**不會**在執行時被呼叫來掛上遊，只用來告訴 TypeScript「上游長什麼樣」。可以鏈式寫多次，欄位會疊在一起：

```typescript
middleware
  .dependsOn(() => {
    return withUser;
  })
  .dependsOn(async () => {
    return withRequestId;
  })
  .mixin(async (ctx, next) => {
    await next();
  });
```

`Middleware.Infer<typeof loadProfile>` **不會**帶上 `dependsOn` 借來的欄位。對外看，這個中介軟體仍像「自己沒往 `ctx` 上加欄位」。借來的型別隻影響你寫這個中介軟體的函式，以及緊跟著的那一次 `.skip((ctx) => { ... })` 裡看到的 `ctx`。再鏈一次 `skip`，就不再帶這些借來的欄位。

漏掛上遊、只寫了 `dependsOn` 時，編譯能過，執行時讀欄位卻是 `undefined`。先核對 `mount` 順序，再查型別。

日常優先用現成的 query、body、cors、各類 auth。執行時要做事、生成 OpenAPI 或 CLI 幫助時還要改契約，見 [自定義中介軟體](/zh-TW/advanced/middleware)。校驗失敗時的 422 文案見 [請求實體](/zh-TW/web/body)、[查詢字串](/zh-TW/web/query)。
