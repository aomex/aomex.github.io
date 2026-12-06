# 服務層

把「查庫、調第三方、讀寫快取」從路由 action 裡挪出去，收成可複用的 **Service**；用 **combineServices** 拼成一個帶型別的 services 袋，在 Web、Console、Cron 裡同一套名字呼叫。

業務類繼承 Service，對外只暴露普通 async 方法；連庫、預熱放在 onInit，釋放放在 onDestroy（保持 protected，別給外面直接調）。

```typescript
import { Service } from '@aomex/common';

export default class UserService extends Service {
  private cache = new Map<number, { name: string }>();

  protected override async onInit(): Promise<void> {
    // [!code highlight]
    // 预热连接、读配置…
  }

  protected override async onDestroy(): Promise<void> {
    this.cache.clear();
  }

  async findById(id: number) {
    return this.cache.get(id) ?? null;
  }
}
```

用工廠 + combineServices 註冊；**需要程序一起來就就緒的業務 Service**寫進 eager。Prisma 客戶端另見下方 `registerLifecycle`，不要放進這隻袋：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  // [!code highlight]
  {
    user: () => import('@/services/user.service'),
  },
  { eager: ['user'] },
);
```

`combineServices` **建立時就會登記關停**：WebApp 收到 `SIGINT` / `SIGTERM`（以及關停收尾）時銷燬，隨後觸發 `exit` 事件（不自動 `process.exit`）；ConsoleApp 在顯式 `await app.exit()`、以及 `SIGINT` / `SIGTERM` / `beforeExit` 時，會銷燬**已載入**例項並跑 `onDestroy`，同樣隨後觸發 `exit`、不自動 `process.exit`。

路由、指令或其它模組裡第一次 `import { services } from '@/services'` 時，袋才會建立（含 eager）。日常用法就是業務程式碼按需 import，不必在入口單獨寫副作用 import。

services 的型別直接來自 combineServices 的鍵名和各個 Service 的**公開方法**：`await services.user.findById(1)` 有完整引數、返回值補全；onInit、onDestroy、private 欄位**不會**出現在 `services.user` 上。同步寫的 Service 方法，從外面調時型別上仍按 **Promise** 走，統一寫 await 即可。

::: tip
別在業務裡自己 `new UserService()` 卻不經 `combineServices`——關停時框架管不到，連線可能漏關。關停過程中再懶載入會直接拋錯。
:::

路由或中介軟體裡：

```typescript
import { services } from '@/services';
import { logger } from '@/services/logger.service';

const user = await services.user.findById(1);
logger.info(`用户已查询 ${user?.name ?? ''}`);
```

在別的檔案 `import { services } from '@/services'` 即可，不必再給模組做額外增強。

## 懶載入與測試注入

正式程式碼裡用 `() => import('@/services/xxx.service')` 推遲載入，冷啟動更快：

```typescript
user: () => import('@/services/user.service'),
```

測試裡注入假實現可以寫成非同步工廠直接返回類：

```typescript
user: async () => FakeUserService,
```

::: warning
業務程式碼不要寫成 `async () => UserService`。類已經跟著當前模組進記憶體了，懶載入形同虛設，還無端佔執行時記憶體。正式環境一律 `() => import('@/services/user.service')`；上面這種寫法只留給測試注入。
:::

每個檔案 `export default class XxxService` 最省心，loader 不用猜多個匯出。

## eager

預設服務是**懶載入**的：第一次 `await services.xxx` 才例項化、跑 `onInit`。`eager` 裡列出的名字會在 `combineServices` 返回前就建好——適合「程序一起來就要就緒」的業務 Service。Prisma 客戶端**不進**這隻袋，用下方的 `registerLifecycle`（腳手架是 `import { prisma } from '@/services/prisma.service'`）。

```typescript
{ eager: ['user'] },
```

本地試跑、極簡 CLI 可以不寫 eager。若在 A 的 `onInit` 裡要 `await services.user.xxx`，而 user 沒進 eager，初始化會拖到第一次業務呼叫，啟動階段容易踩時序坑。

## 生命週期鉤子

有些資源不進 `services` 袋（例如模組級 PrismaClient、外掛內部的 Redis store），但仍要在程序啟動時連上、關停時斷開。這時用 `registerLifecycle`：登記時立刻跑 `onInit`；`WebApp` 關停收尾、以及 `ConsoleApp` 的 `exit()` / 訊號 / `beforeExit` 時再跑 `onDestroy`。

懶連線場景（介面卡、自建客戶端）常見寫法是「門閂 + 失敗清空」，方便下次再試——本函式**不會**自動重試：

```typescript
import { registerLifecycle } from '@aomex/common';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
let ready: Promise<void> | undefined;

function ensureReady() {
  ready ??= registerLifecycle({
    // [!code focus:7]
    onInit: () => prisma.$connect(),
    onDestroy: () => prisma.$disconnect(),
  }).catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}
```

一次性連上（啟動指令碼、模組頂層）也可以直接 `await registerLifecycle({ … })`。它返回的是 **`onInit` 完成的 Promise**；`onInit` 失敗則拒絕且**不會**登記 `onDestroy`。`onDestroy` 只在 `WebApp` / `ConsoleApp` 關停時由框架統一觸發，沒有單獨的「取消登記」 API——若 `onInit` 失敗需要重試，用 `ready ??= registerLifecycle(…).catch(…)` 清空門閂後再連。限流等外掛內部也會用同一套鉤子，業務側一般不用再為它們登記一遍。

已經放進 `combineServices` 的類繼續用 `onInit` / `onDestroy` 即可，不必再套一層 `registerLifecycle`。

## 多袋

大倉按域拆多個 `combineServices` 即可——每調一次都會登記關停，訊號到來時一併銷燬。業務側按域 `import` 對應袋：

```typescript
// src/services/billing.ts
export const billing = await combineServices({
  invoice: () => import('@/services/invoice.service'),
});

// src/services/identity.ts
export const identity = await combineServices({
  user: () => import('@/services/user.service'),
});
```

入口裡把會用到的袋都 import 一遍（觸發建立與 eager）。類名以 Service 結尾時，[`createRemember`](/zh-TW/core/cache#快取裝飾器) 等會用去掉字尾後的名字區分快取鍵（UserService → User）。

服務之間互相呼叫：在類裡 `import { services } from '@/services'`，再 `await services.other.method()` 即可。類內 `this.foo()` 照常寫；只有**跨類**才用 `await services.other.foo()`。

## 下一步

- 共享 `Caching`、`createRemember`：[快取](/zh-TW/core/cache)
- 全站 `Logger`：[日誌](/zh-TW/core/logger)
- 主題生產與消費：[Kafka](/zh-TW/core/kafka)
- 路由怎麼寫薄：[介面路由](/zh-TW/web/router)
- 關停與 `exit` 事件：[Web 應用入口 · shutdown](/zh-TW/web/#shutdown)
