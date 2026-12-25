---
outline: deep
---

# 自定義中介軟體

[中介軟體](/zh-TW/core/middleware) 是請求進來時先做事、業務跑完還能收尾的一層函式。日常組合用 `middleware.mixin`、`.skip()`、`dependsOn` 就夠。有時執行時要做事，生成 OpenAPI 或 Console 幫助時還要往契約裡寫一筆。把這兩件事寫在同一個中介軟體裡，改一處兩邊一起變。

按本頁做完，每條請求會帶上 `traceId`，action 裡能讀到；生成的 Swagger 裡能看到響應頭 `X-Trace-Id`。先會掛中介軟體，見 [中介軟體](/zh-TW/core/middleware)。Web 專案需已有 `src/web.ts`。

## 先分清 mixin、web、console

| 你要的效果 | 用哪個 |
| --- | --- |
| 只改執行時 `ctx`，文件不用管 | `middleware.mixin`（見 [中介軟體](/zh-TW/core/middleware)） |
| Web：執行時 + 改 OpenAPI | `middleware.web({ fn, openapi })` |
| Console：執行時 + 改 `--help` | `middleware.console({ fn, help })` |

`middleware.web` 只能掛到 Web；`middleware.console` 只能掛到 Console。兩邊都要同一段邏輯時，先抽成普通函式，再各包一層。

`middleware.web` 也可以只傳入一個函式，相當於只寫了 `fn`、不改文件。

## 先讓每條請求帶上 traceId

目標：每條請求生成一個 `traceId`，後面的 action 能讀到。

`middleware.web<{ readonly traceId: string }>` 裡的泛型，是告訴 TypeScript「這個中介軟體會往 ctx 上掛 `traceId`」。寫上之後，更後面的中介軟體和同一條路由的 action 裡才會補全這個欄位。只賦值、不寫泛型，執行時有值，型別裡仍當它不存在。

新建 `src/middleware/trace-id.md.ts`（中介軟體檔案習慣用 `.md.ts` 字尾，和腳手架一致）：

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID(); // [!code highlight]
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
});
```

記得呼叫 `next()`，請求才會繼續往下走。這裡用 `return next()`，把後續流程交出去。漏調 `next()`，請求會停在這一層。

掛到應用上。開啟 `src/web.ts`，把 `traceId` 放進 `mount`，放在 `routers(...)` 前面：

```typescript
import { routers, WebApp } from '@aomex/web';
import { traceId } from '@/middleware/trace-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    traceId,
    routers('./src/routers'),
  ],
});
```

全域性中介軟體往 ctx 掛了欄位時，還要在入口檔案裡宣告，action 才能補全。腳手架專案通常已有類似的 `declare module`。若沒有，在 `src/web.ts` 末尾加上（`app` 換成你的例項名）：

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

任意路由的 action 裡現在可以讀 `ctx.traceId`：

```typescript
action: async (ctx) => {
  ctx.send({ ok: true, traceId: ctx.traceId });
};
```

啟動服務後：

```bash
curl -i http://localhost:3000/
```

響應頭裡應能看到 `X-Trace-Id`。這時 Swagger 裡還不會出現這個頭的說明：執行時和文件是分開寫的。

漏寫泛型，action 裡 `ctx.traceId` 沒有補全。入口漏了 `declare module` 也一樣。`middleware.web` 掛到 Console 會型別報錯，應改用 `middleware.console`。健康檢查仍被鑑權擋住時，用 `.skip()`，見 [中介軟體 · skip](/zh-TW/core/middleware#用-skip-繞過某類請求)。

## 補上 OpenAPI 鉤子

在同一個 `middleware.web` 引數物件里加 `openapi`。生成文件掃路由時，會呼叫這些鉤子，讓你改當前 operation 或整份 document。

鉤子按掃描順序選用，不必全寫：

| 鉤子 | 什麼時候用 |
| --- | --- |
| `onDocument` | 掃具體路徑前，寫入鑑權方案、全域性 `components` |
| `onPath` | 進入某一條 path 時改 path 物件 |
| `onMethod` | 給當前這條 operation 加引數、響應、security |
| `postMethod` | 同一條 operation 上，其它注入寫完後再收尾 |
| `postPath` | 這條 path 收尾 |
| `postDocument` | 整份文件收尾 |

鉤子裡改錯結構，服務啟動時不一定報錯，要在生成結果裡核對。生成步驟見 [生成OpenAPI](/zh-TW/openapi/)。

執行有響應頭、Swagger 沒有時，多半是寫了 `fn` 忘了 `openapi`，或生成時沒掃到掛載該中介軟體的路由。

### onMethod：改當前這條介面

給每條掛了 `traceId` 的介面補一個響應頭說明。把 `src/middleware/trace-id.md.ts` 換成：

```typescript
// src/middleware/trace-id.md.ts
import { middleware } from '@aomex/common';

export const traceId = middleware.web<{
  readonly traceId: string;
}>({
  fn: async (ctx, next) => {
    ctx.traceId = crypto.randomUUID();
    ctx.response.setHeader('X-Trace-Id', ctx.traceId);
    return next();
  },
  openapi: { // [!code ++]
    onMethod(methodItem) { // [!code ++]
      methodItem.responses ||= {}; // [!code ++]
      const ok = methodItem.responses['200']; // [!code ++]
      if (ok && typeof ok === 'object' && 'description' in ok) { // [!code ++]
        ok.headers ||= {}; // [!code ++]
        ok.headers['X-Trace-Id'] = { // [!code ++]
          schema: { type: 'string', format: 'uuid' }, // [!code ++]
          description: '請求追蹤 ID', // [!code ++]
        }; // [!code ++]
      } // [!code ++]
    }, // [!code ++]
  }, // [!code ++]
});
```

重新跑生成，或開啟 Swagger。掛了該中介軟體、並且聲明瞭 200 響應的 operation 上，應能看到 `X-Trace-Id`。若路由沒寫 `response()`，200 槽可能還不存在，鉤子裡要先保證結構在。

`onMethod` 的第二個引數裡有 `document`、`pathName`、`pathItem`、`methodName`，需要按路徑區分時再用。

### onDocument：動整份規範

鑑權方案、全域性 `components` 等所有 operation 共用的塊，用 `onDocument` 在掃路由前寫入：

```typescript
import { middleware } from '@aomex/common';

export const bearerOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    onDocument(document) { // [!code highlight]
      document.components ||= {};
      document.components.securitySchemes = {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      };
    },
  },
});
```

把它掛到 `WebApp.mount`。生成後的文件裡應出現 `bearerAuth`。真正校驗令牌仍要靠鑑權中介軟體，見 [身份認證](/zh-TW/web/auth/)。

### onPath：改某一條路徑

需要給整條 path（其下所有方法）補說明時用 `onPath`：

```typescript
import { middleware } from '@aomex/common';

export const markAdminPath = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: { // [!code focus:7]
    onPath(pathItem, opts) {
      if (opts.pathName.startsWith('/admin')) {
        pathItem.summary = '管理端介面';
      }
    },
  },
});
```

### postMethod：等別人寫完再改

`postMethod` 在同一條 operation 上、於其它注入（路由上的 `response()`、錯誤格式等）之後執行，適合統一補欄位。例如給還沒寫 `security` 的介面標上預設方案：

```typescript
import { middleware } from '@aomex/common';

export const defaultBearerSecurity = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postMethod(methodItem) { // [!code highlight]
      if (!methodItem.security) {
        methodItem.security = [{ bearerAuth: [] }];
      }
    },
  },
});
```

掛在全域性 `mount` 時，掃到的每條 operation 都會跑一遍。只想作用於部分路由時，改掛到那些路由的 `mount` 上。

### postPath / postDocument

`postPath` 在這條 path 的方法都處理完後呼叫，簽名與 `onPath` 相同。`postDocument` 在整份文件收尾時呼叫，簽名與 `onDocument` 相同。需要「等前面的鉤子都寫完再統一改」時再用。

```typescript
import { middleware } from '@aomex/common';

export const finishOpenapi = middleware.web({
  fn: async (_ctx, next) => {
    return next();
  },
  openapi: {
    postDocument(document) {
      document.info.description = '示例 API';
    },
  },
});
```

中介軟體若執行時什麼都不做、只為改文件，先看能不能寫在路由 `docs` 或生成器配置裡。空跑一層會讓 `mount` 更難讀。

## Console：往幫助裡寫說明

終端指令要往 `--help` 裡補一段說明時，用 `middleware.console` 加 `help`。`fn` 仍是執行時邏輯；`help` 在收集幫助樹時呼叫。

幫助鉤子：

| 鉤子 | 什麼時候用 |
| --- | --- |
| `onDocument` | 整份幫助開始收集時 |
| `onCommandItem` | 改某一條指令的 summary、引數 |
| `postCommandItem` | 該指令其它注入寫完後再改 |
| `postDocument` | 整份幫助收尾 |

`onCommandItem` 的 `commandItem` 上可以改這些欄位：`showInHelp`、`summary`、`description`、`parameters`。引數項常見欄位：`name`、`alias`、`description`、`required`、`deprecated`、`type`（`'array' | 'count' | 'boolean' | 'number' | 'string'`）、`defaultValue`。

新建 `src/middleware/dry-run.md.ts`：

```typescript
// src/middleware/dry-run.md.ts
import { middleware } from '@aomex/common';

export const withDryRunFlag = middleware.console({
  fn: async (_ctx, next) => {
    return next();
  },
  help: { // [!code focus:14]
    onCommandItem(commandItem, opts) {
      if (opts.commandName !== 'migrate') {
        return;
      }
      commandItem.parameters ||= [];
      commandItem.parameters.push({
        name: 'dry-run',
        type: 'boolean',
        description: '只打印將要執行的步驟，不改庫',
      });
    },
  },
});
```

把 `withDryRunFlag` 掛到對應指令或 `ConsoleApp` 的 `mount` 上。入口見 [Console 應用入口](/zh-TW/console/)。然後在專案根目錄執行：

```bash
pnpm aomex migrate -h
```

幫助裡應出現 `dry-run` 說明。執行時是否真的識別這個引數，還要在指令的 options 裡宣告；幫助鉤子只改文件樹。`help` 沒掛上，或 `commandName` 和真實指令名不一致時，`-h` 裡看不到新引數。

`onDocument` 可以改整份幫助物件（鍵是指令名）。`opts.children` / `opts.collectCommand` 用於繼續收集子中介軟體，按編輯器型別提示呼叫即可。

## 兩邊共用同一段邏輯

Web 和 Console 都要生成 `traceId` 時，不要複製兩份。抽函式，再包：

```typescript
import { middleware } from '@aomex/common';

const assignTraceId = (ctx: { traceId: string }) => { // [!code focus:3]
  ctx.traceId = crypto.randomUUID();
};

export const webTraceId = middleware.web<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
  openapi: {
    onMethod(methodItem) {
      methodItem.responses ||= {};
    },
  },
});

export const consoleTraceId = middleware.console<{ readonly traceId: string }>({
  fn: async (ctx, next) => {
    assignTraceId(ctx);
    return next();
  },
});
```

上面 `onMethod` 只示意位置，真正補響應頭仍按前面的完整寫法。順序、`.skip()`、`dependsOn`、ctx 合併見 [中介軟體](/zh-TW/core/middleware)。現成外掛見 [訪問日誌](/zh-TW/web/middleware/access-log)、[統一入口 Auth](/zh-TW/web/auth/)。
