---
outline: deep
---

# 非同步鏈路追蹤

訪問日誌只會告訴你這一條請求花了 800ms。要找出**哪幾個 await 吃了時間**，需要在本請求裡把各段耗時收成一棵樹。`@aomex/async-trace` 做的就是這件事：適合慢介面排查、Service 裡一串 IO 剖分。日常增刪改查不必預設依賴它。

若你要的是跨多個服務的標準全鏈路，用 [OpenTelemetry](https://opentelemetry.io/docs/)（業界通用的追蹤與指標方案）。本包更輕，只覆蓋當前 Node 程序裡的非同步呼叫樹，不替代分散式追蹤。訪問日誌只記總耗時，見 [訪問日誌](/zh-TW/web/middleware/access-log)；本頁負責拆子步驟。專案已經有 [日誌](/zh-TW/core/logger) 的話，慢請求回撥可以直接打進去。

## 安裝

在專案根目錄執行。peer 是 `@aomex/common`：

```bash
pnpm add @aomex/async-trace @aomex/common
```

腳手架若在建立專案時勾選了 async-trace，通常已經裝好，並且 `src/middleware/trace.md.ts` 裡已有慢請求回撥（預設超過 1 秒才打）。沒有就按下面從零掛。

## 全請求包一層

`traceMiddleware` 給每一次請求開一棵根節點。第一個引數是這棵樹的標籤，會出現在 `toStack` 文本里。第二個引數可選：請求結束後的回撥，適合只打慢請求再交給日誌。

**新建**（或開啟腳手架已有的）`src/middleware/trace.md.ts`：

```typescript
// src/middleware/trace.md.ts
import { asyncTrace, traceMiddleware } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

export const httpSlowTrace = traceMiddleware('request', (record) => {
  if (record.duration > 500) { // [!code focus:4]
    logger.warn(asyncTrace.toStack([record]));
  }
});
```

開啟 `src/web.ts`，把中介軟體掛進 `mount`，放在 `routers` **之前**，這樣整段路由都在這棵樹裡：

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { httpSlowTrace } from '@/middleware/trace.md';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    httpSlowTrace,
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

`traceMiddleware` 是 mixin 中介軟體，可以直接放進 Web mount；Console 的指令 mount 同樣能掛。某一組 API 慢、不想全站開銷時，掛到那個 [Router](/zh-TW/web/router) 的 `mount` 即可。中介軟體順序見 [Web 應用](/zh-TW/web/)、手寫中介軟體見 [自定義中介軟體](/zh-TW/advanced/middleware)。

掛了之後，請求裡可用 `ctx.asyncTrace.record`（具體欄位按型別提示來）。根記錄要等後面的任務結束後才會生成，所以不要在 action 開頭就當它已經有完整耗時。沒掛卻指望 `ctx.asyncTrace` 時，型別和執行時都不會有根記錄；要麼掛中介軟體，要麼只用區域性 `traceBlock`。

生產環境全量打棧、不設閾值會有執行時開銷。在 callback 裡按 `duration` 或採樣再寫日誌。上面例子只打超過 500 毫秒的請求。

## 怎麼確認做成了

先啟動：

```bash
pnpm start
```

找一條會變慢的介面（或臨時在 action 裡 `await` 一個超過 500ms 的等待），打一次請求。終端裡應出現類似：

```text
request: 812ms
    loadUser: 640ms
```

沒有慢請求時不會打這棵樹。閾值太低會刷屏，太高則排障時看不到。

## Service 裡剖分熱點

全請求只能看到總耗時。要拆哪一次查庫慢，在 Service 裡用 `traceBlock` 包住一段 await。巢狀後 `toStack` 打出來是縮排結構。第一個引數是標籤，第二個是要跑的非同步函式，第三個可選回撥能拿到這一段的記錄。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';
import { traceBlock } from '@aomex/async-trace';

export default class UserService extends Service {
  async loadUser(id: number) {
    return traceBlock('loadUser', async () => { // [!code focus:6]
      const profile = await db.profile.find(id);
      const prefs = await db.prefs.find(id);
      return { profile, prefs };
    });
  }
}
```

只想在算完後自己處理這一段記錄時，傳第三個回撥：

```typescript
import { traceBlock } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

await traceBlock(
  'loadUser',
  async () => {
    return db.user.find(id);
  },
  (record) => {
    logger.debug(`loadUser ${record.duration}ms`); // [!code highlight]
  },
);
```

`traceBlock` 的返回值就是你在第二參裡 `return` 的值，用法和直接 `await` 那段邏輯一樣。

## 給類方法加裝飾器

類方法裡多個 await 時，裝飾器比手寫 `traceBlock` 乾淨。方法必須是 **async**。未傳 label 時預設類似 `ClassName.methodName`；若類上有去掉 `Service` 字尾的名字，會用那個短名，看棧時好認。

```typescript
import { Service } from '@aomex/common';
import { traceMethod } from '@aomex/async-trace';

export default class UserService extends Service {
  @traceMethod() // [!code highlight]
  async load() {
    return [];
  }
}
```

標籤寫成固定字串：

```typescript
@traceMethod('load-user')
async load() {
  return [];
}
```

按引數生成標籤，或在方法結束後看這一段耗時：

```typescript
import { Service } from '@aomex/common';
import { traceMethod } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

export default class UserService extends Service {
  @traceMethod( // [!code focus:8]
    (id: number) => {
      return `load-user:${id}`;
    },
    (record) => {
      logger.debug(`${record.label} ${record.duration}ms`);
    },
  )
  async load(id: number) {
    return db.user.find(id);
  }
}
```

`@traceMethod` 只包這一次方法呼叫。方法內部再 `await` 的 `traceBlock` / `asyncTrace.run` 會成為它的子節點。

## 在已有的樹裡再開子節點：run

`asyncTrace.run(label, callback)` 在已開啟的樹裡再開子節點。沒掛全站 `traceMiddleware`、只在某段邏輯裡剖分時也可以單獨用。回撥會收到子節點 `id`，便於和 `getRecord` 對照。

```typescript
import { Router } from '@aomex/web';
import { asyncTrace } from '@aomex/async-trace';

export const router = new Router();

router.get('/report', {
  action: async (ctx) => {
    const data = await asyncTrace.run('build-report', async () => { // [!code focus:8]
      const summary = await loadSummary();
      const details = await asyncTrace.run('load-details', async () => {
        return loadDetails();
      });
      return { summary, details };
    });
    ctx.send(data);
  },
});
```

`run` 的返回值就是回撥的返回值。回撥拋錯時，這段記錄會帶上 `error`，異常繼續往外拋。

## 把記錄打成縮排文本：toStack

請求結束或慢路徑回撥裡拿到記錄後，用 `toStack` 打成縮排文本。第一個引數是記錄陣列；第二個是每一級縮排的空格數，預設 `4`；第三個是當前層級，一般不用傳。

```typescript
import { asyncTrace, type AsyncTraceRecord } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

function logSlow(record: AsyncTraceRecord) {
  if (record.duration > 500) {
    logger.warn(asyncTrace.toStack([record], 2)); // [!code highlight]
  }
}
```

預設 4 格縮排：

```typescript
logger.warn(asyncTrace.toStack([record]));
```

記錄裡一般有 `id`、`label`、`start`、`end`、`duration`（毫秒）、`parent`、`children`、`error`。排障時盯 `duration` 和 `label` 就夠的情況很多。

## 按 id 取回記錄：getRecord

`run` 的回撥會收到這段的 `id`。樹還沒被收走時，可以用 `asyncTrace.getRecord(id)` 取回對應記錄。若取到的是**根**記錄，會從內部列表裡拿掉，避免越積越多。日常更常見的是用 `traceMiddleware` / `traceBlock` / `traceMethod` 的回撥，不必自己 `getRecord`。

```typescript
import { asyncTrace } from '@aomex/async-trace';

await asyncTrace.run('once', async (id) => {
  const current = asyncTrace.getRecord(id);
  return current.label;
});
```

`asyncTrace.records` 是尚未收成樹的記錄列表，框架收尾時會整理。業務程式碼不要依賴它做持久化。

訪問日誌記總耗時，鏈路追蹤拆子步驟。日誌裡帶上 `requestId` 見 [日誌 · withBindings](/zh-TW/core/logger#請求級上下文withbindings)。本包不替代 OpenTelemetry 等分散式 trace，跨服務還得用標準方案。
