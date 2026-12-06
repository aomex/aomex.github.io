# 服务层

把「查库、调第三方、读写缓存」从路由 action 里挪出去，收成可复用的 **Service**；用 **combineServices** 拼成一个带类型的 services 袋，在 Web、Console、Cron 里同一套名字调用。

业务类继承 Service，对外只暴露普通 async 方法；连库、预热放在 onInit，释放放在 onDestroy（保持 protected，别给外面直接调）。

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

用工厂 + combineServices 注册；**需要进程一起来就就绪的业务 Service**写进 eager。Prisma 客户端另见下方 `registerLifecycle`，不要放进这只袋：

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

`combineServices` **创建时就会登记关停**：WebApp 收到 `SIGINT` / `SIGTERM`（以及关停收尾）时销毁，随后触发 `exit` 事件（不自动 `process.exit`）；ConsoleApp 在显式 `await app.exit()`、以及 `SIGINT` / `SIGTERM` / `beforeExit` 时，会销毁**已加载**实例并跑 `onDestroy`，同样随后触发 `exit`、不自动 `process.exit`。

路由、指令或其它模块里第一次 `import { services } from '@/services'` 时，袋才会创建（含 eager）。日常用法就是业务代码按需 import，不必在入口单独写副作用 import。

services 的类型直接来自 combineServices 的键名和各个 Service 的**公开方法**：`await services.user.findById(1)` 有完整参数、返回值补全；onInit、onDestroy、private 字段**不会**出现在 `services.user` 上。同步写的 Service 方法，从外面调时类型上仍按 **Promise** 走，统一写 await 即可。

::: tip
别在业务里自己 `new UserService()` 却不经 `combineServices`——关停时框架管不到，连接可能漏关。关停过程中再懒加载会直接抛错。
:::

路由或中间件里：

```typescript
import { services } from '@/services';
import { logger } from '@/services/logger.service';

const user = await services.user.findById(1);
logger.info(`用户已查询 ${user?.name ?? ''}`);
```

在别的文件 `import { services } from '@/services'` 即可，不必再给模块做额外增强。

## 懒加载与测试注入

正式代码里用 `() => import('@/services/xxx.service')` 推迟加载，冷启动更快：

```typescript
user: () => import('@/services/user.service'),
```

测试里注入假实现可以写成异步工厂直接返回类：

```typescript
user: async () => FakeUserService,
```

::: warning
业务代码不要写成 `async () => UserService`。类已经跟着当前模块进内存了，懒加载形同虚设，还无端占运行时内存。正式环境一律 `() => import('@/services/user.service')`；上面这种写法只留给测试注入。
:::

每个文件 `export default class XxxService` 最省心，loader 不用猜多个导出。

## eager

默认服务是**懒加载**的：第一次 `await services.xxx` 才实例化、跑 `onInit`。`eager` 里列出的名字会在 `combineServices` 返回前就建好——适合「进程一起来就要就绪」的业务 Service。Prisma 客户端**不进**这只袋，用下方的 `registerLifecycle`（脚手架是 `import { prisma } from '@/services/prisma.service'`）。

```typescript
{ eager: ['user'] },
```

本地试跑、极简 CLI 可以不写 eager。若在 A 的 `onInit` 里要 `await services.user.xxx`，而 user 没进 eager，初始化会拖到第一次业务调用，启动阶段容易踩时序坑。

## 生命周期钩子

有些资源不进 `services` 袋（例如模块级 PrismaClient、插件内部的 Redis store），但仍要在进程启动时连上、关停时断开。这时用 `registerLifecycle`：登记时立刻跑 `onInit`；`WebApp` 关停收尾、以及 `ConsoleApp` 的 `exit()` / 信号 / `beforeExit` 时再跑 `onDestroy`。

懒连接场景（适配器、自建客户端）常见写法是「门闩 + 失败清空」，方便下次再试——本函数**不会**自动重试：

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

一次性连上（启动脚本、模块顶层）也可以直接 `await registerLifecycle({ … })`。它返回的是 **`onInit` 完成的 Promise**；`onInit` 失败则拒绝且**不会**登记 `onDestroy`。`onDestroy` 只在 `WebApp` / `ConsoleApp` 关停时由框架统一触发，没有单独的「取消登记」 API——若 `onInit` 失败需要重试，用 `ready ??= registerLifecycle(…).catch(…)` 清空门闩后再连。限流等插件内部也会用同一套钩子，业务侧一般不用再为它们登记一遍。

已经放进 `combineServices` 的类继续用 `onInit` / `onDestroy` 即可，不必再套一层 `registerLifecycle`。

## 多袋

大仓按域拆多个 `combineServices` 即可——每调一次都会登记关停，信号到来时一并销毁。业务侧按域 `import` 对应袋：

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

入口里把会用到的袋都 import 一遍（触发创建与 eager）。类名以 Service 结尾时，[`createRemember`](/zh/core/cache#缓存装饰器) 等会用去掉后缀后的名字区分缓存键（UserService → User）。

服务之间互相调用：在类里 `import { services } from '@/services'`，再 `await services.other.method()` 即可。类内 `this.foo()` 照常写；只有**跨类**才用 `await services.other.foo()`。

## 下一步

- 共享 `Caching`、`createRemember`：[缓存](/zh/core/cache)
- 全站 `Logger`：[日志](/zh/core/logger)
- 主题生产与消费：[Kafka](/zh/core/kafka)
- 路由怎么写薄：[接口路由](/zh/web/router)
- 关停与 `exit` 事件：[Web 应用入口 · shutdown](/zh/web/#shutdown)
