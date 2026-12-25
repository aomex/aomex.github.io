# 服務層

路由的 action 裡如果又查庫、又調第三方、又讀寫快取，介面會越寫越厚，Web、Console、Cron 也沒法共用同一段邏輯。**服務層（Service）** 把這些業務動作收成一個類：對外只露出普通方法。再用 `combineServices` 拼成一隻帶型別的 `services` 袋，各處用同一套名字呼叫。

你接下來會新建 `UserService`，掛進 `src/services/index.ts`，再在路由裡 `await services.user.findById(1)`。專案已經用 [快速安裝](/zh-TW/starting/installation) 拉起來的話，`src/services/` 多半已經在；沒有就按下面從空檔案做。服務層在 `@aomex/common` 裡，不用另裝包。

## 先寫一個最小 Service

**新建** `src/services/user.service.ts`。類名以 `Service` 結尾，並用 `export default` 匯出——後面的 loader 最省心，不用猜模組裡到底匯出了哪一個類。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  private cache = new Map<number, { name: string }>();

  protected override async onInit(): Promise<void> {
    this.cache.set(1, { name: 'Ada' });
  }

  protected override async onDestroy(): Promise<void> {
    this.cache.clear();
  }

  async findById(id: number) {
    return this.cache.get(id) ?? null;
  }
}
```

`onInit` 在這個服務第一次被用到（或你把它寫進後面的 `eager`）時跑一次，適合預熱、讀配置。`onDestroy` 在程序關停時由 `WebApp` / `ConsoleApp` 呼叫，適合清空本機快取、釋放這個服務自己握著的資源。兩個方法都保持 `protected`，路由裡看不到它們。業務只暴露普通方法，例如 `findById`。從外面調時，型別上一律按 Promise 走，統一寫 `await`。

自己 `new UserService()`、不經過 `combineServices` 時，關停流程管不到這個例項，裡面握著的資源可能漏釋放。

## 用 combineServices 拼成一隻袋

**開啟**（沒有就新建）`src/services/index.ts`。`combineServices` 的每個值都必須是非同步工廠。正式程式碼寫成懶載入：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  user: () => import('./user.service.js'), // [!code highlight]
});
```

`./user.service.js` 裡的 `.js` 是 TypeScript / Node ESM 的寫法，對應的原始檔仍是 `user.service.ts`。

業務程式碼按需 `import { services } from '@/services'`。袋在第一次被 import 時建立。不必在入口再寫一次「副作用 import」。

關停時會發生這些事：

- `WebApp` 收到 `SIGINT` / `SIGTERM`（以及關停收尾）時，銷燬**已經載入過**的例項，跑 `onDestroy`，隨後觸發 `exit` 事件（不自動 `process.exit`）。詳見 [Web 應用入口 · shutdown](/zh-TW/web/#shutdown)。
- `ConsoleApp` 在顯式 `await app.exit()`、以及 `SIGINT` / `SIGTERM` / `beforeExit` 時，同樣銷燬已載入例項並跑 `onDestroy`，隨後觸發 `exit`、不自動 `process.exit`。

關停開始後再去調還沒載入的服務，會直接拋錯。

## 在路由裡呼叫

路由檔案裡 import 這隻袋即可。若專案裡已有 [日誌](/zh-TW/core/logger)，可以一起打一行：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { params } from '@aomex/web';
import { services } from '@/services';
import { logger } from '@/services/logger.service';

export const router = new Router();

router.get('/users/:id', {
  mount: [
    params({
      id: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id); // [!code focus:3]
    logger.info(`使用者已查詢 ${user?.name ?? ''}`);
    ctx.send(user);
  },
});
```

`await services.user.findById(1)` 有完整的引數、返回值補全。`onInit`、`onDestroy`、`private` 欄位不會出現在 `services.user` 上。類裡面互相呼叫仍寫 `this.foo()`；跨類才 `await services.other.foo()`。

## 怎麼確認做成了

在專案根目錄啟動：

```bash
pnpm start
```

瀏覽器開啟 `http://localhost:3000/users/1`（埠以你專案的 `PORT` 為準）。若 `onInit` 裡寫了 `{ name: 'Ada' }`，你會看到類似：

```json
{ "name": "Ada" }
```

終端裡若掛了 logger，還會有一行「使用者已查詢 Ada」。`/users/2` 若快取裡沒有，會得到 `null`。

## 測試裡換成假實現

正式程式碼推遲載入，冷啟動更輕：

```typescript
user: () => import('./user.service.js'),
```

測試裡要換成假實現時，可以寫成非同步工廠，直接返回類：

```typescript
user: async () => {
  return FakeUserService;
},
```

業務程式碼不要寫成 `async () => { return UserService; }`。類已經跟著當前模組進記憶體了，懶載入形同虛設。正式環境一律 `() => import('./user.service.js')`；「直接返回類」只留給測試。loader 也不能直接傳 `UserService` 這個類本身，型別上會攔住。

## 程序一起來就要就緒：eager

預設服務是懶載入的：第一次 `await services.xxx` 才例項化、跑 `onInit`。`eager` 裡列出的名字會在 `combineServices` 返回前就建好——適合「程序一起來就要就緒」的業務 Service。

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  {
    user: () => import('./user.service.js'),
  },
  { eager: ['user'] }, // [!code highlight]
);
```

本地試跑、極簡 CLI 可以不寫 `eager`。若在 A 的 `onInit` 裡要 `await services.user.xxx`，而 `user` 沒進 `eager`，初始化會拖到第一次業務呼叫，啟動階段容易對不上時序。

資料庫客戶端不要放進這隻袋。腳手架是模組級匯出（例如 `export const prisma`），連線怎麼管見 [Prisma](/zh-TW/orm/prisma)、[Drizzle](/zh-TW/orm/drizzle)、[Mongoose](/zh-TW/orm/mongoose)。

## 不進服務袋、但要在關停時斷開

有些連線不做成 `UserService` 這種類，而是模組級匯出的客戶端。啟動時要連上，程序退出時要斷開。這時用 `registerLifecycle`：呼叫時立刻跑 `onInit`，`WebApp` / `ConsoleApp` 關停時再跑 `onDestroy`。它從 `@aomex/common` 引入，不用另裝包。

開啟腳手架生成的 `src/services/prisma.service.ts`，檔案末尾通常已經是這樣（客戶端怎麼建立，見 [Prisma](/zh-TW/orm/prisma)）：

```typescript
// src/services/prisma.service.ts 末尾
import { registerLifecycle } from '@aomex/common';

await registerLifecycle({
  onInit: () => {
    return prisma.$connect();
  },
  onDestroy: () => {
    return prisma.$disconnect();
  },
});
```

上面這塊貼在檔案末尾；`prisma` 沿用本檔案已經建立好的客戶端。沒有資料庫腳手架時，也可以在自己的客戶端檔案裡照這個形狀登記。

`onInit` 失敗時，這次登記不會生效，關停時也不會去跑 `onDestroy`。啟動腳本里若自己 `await registerLifecycle(...)`，失敗會直接丟擲來。沒有單獨的「取消登記」方法。

## 大倉按域拆多隻袋

業務按域拆多個 `combineServices` 即可。業務側按域 `import` 對應袋：

```typescript
// src/services/billing.ts
import { combineServices } from '@aomex/common';

export const billing = await combineServices({
  invoice: () => import('./invoice.service.js'),
});
```

```typescript
// src/services/identity.ts
import { combineServices } from '@aomex/common';

export const identity = await combineServices({
  user: () => import('./user.service.js'),
});
```

入口裡把會用到的袋都 import 一遍，這樣啟動時就會建袋，寫了 `eager` 的服務也會就緒。類名以 `Service` 結尾時，[`createRemember`](/zh-TW/core/cache#快取裝飾器) 等會用去掉字尾後的名字區分快取鍵（`UserService` → `User`）。

服務之間互相呼叫：在類裡 `import { services } from '@/services'`，再 `await services.other.method()`。

業務方法裡反覆「先讀快取、沒有再算、再寫入」時，用 [快取](/zh-TW/core/cache) 裡的 `@remember`。路由怎麼寫薄，見 [介面路由](/zh-TW/web/router)。
