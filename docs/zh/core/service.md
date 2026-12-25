# 服务层

路由的 action 里如果又查库、又调第三方、又读写缓存，接口会越写越厚，Web、Console、Cron 也没法共用同一段逻辑。**服务层（Service）** 把这些业务动作收成一个类：对外只露出普通方法。再用 `combineServices` 拼成一只带类型的 `services` 袋，各处用同一套名字调用。

你接下来会新建 `UserService`，挂进 `src/services/index.ts`，再在路由里 `await services.user.findById(1)`。项目已经用 [快速安装](/zh/starting/installation) 拉起来的话，`src/services/` 多半已经在；没有就按下面从空文件做。服务层在 `@aomex/common` 里，不用另装包。

## 先写一个最小 Service

**新建** `src/services/user.service.ts`。类名以 `Service` 结尾，并用 `export default` 导出——后面的 loader 最省心，不用猜模块里到底导出了哪一个类。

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

`onInit` 在这个服务第一次被用到（或你把它写进后面的 `eager`）时跑一次，适合预热、读配置。`onDestroy` 在进程关停时由 `WebApp` / `ConsoleApp` 调用，适合清空本机缓存、释放这个服务自己握着的资源。两个方法都保持 `protected`，路由里看不到它们。业务只暴露普通方法，例如 `findById`。从外面调时，类型上一律按 Promise 走，统一写 `await`。

自己 `new UserService()`、不经过 `combineServices` 时，关停流程管不到这个实例，里面握着的资源可能漏释放。

## 用 combineServices 拼成一只袋

**打开**（没有就新建）`src/services/index.ts`。`combineServices` 的每个值都必须是异步工厂。正式代码写成懒加载：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  user: () => import('./user.service.js'), // [!code highlight]
});
```

`./user.service.js` 里的 `.js` 是 TypeScript / Node ESM 的写法，对应的源文件仍是 `user.service.ts`。

业务代码按需 `import { services } from '@/services'`。袋在第一次被 import 时创建。不必在入口再写一次「副作用 import」。

关停时会发生这些事：

- `WebApp` 收到 `SIGINT` / `SIGTERM`（以及关停收尾）时，销毁**已经加载过**的实例，跑 `onDestroy`，随后触发 `exit` 事件（不自动 `process.exit`）。详见 [Web 应用入口 · shutdown](/zh/web/#shutdown)。
- `ConsoleApp` 在显式 `await app.exit()`、以及 `SIGINT` / `SIGTERM` / `beforeExit` 时，同样销毁已加载实例并跑 `onDestroy`，随后触发 `exit`、不自动 `process.exit`。

关停开始后再去调还没加载的服务，会直接抛错。

## 在路由里调用

路由文件里 import 这只袋即可。若项目里已有 [日志](/zh/core/logger)，可以一起打一行：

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
    logger.info(`用户已查询 ${user?.name ?? ''}`);
    ctx.send(user);
  },
});
```

`await services.user.findById(1)` 有完整的参数、返回值补全。`onInit`、`onDestroy`、`private` 字段不会出现在 `services.user` 上。类里面互相调用仍写 `this.foo()`；跨类才 `await services.other.foo()`。

## 怎么确认做成了

在项目根目录启动：

```bash
pnpm start
```

浏览器打开 `http://localhost:3000/users/1`（端口以你项目的 `PORT` 为准）。若 `onInit` 里写了 `{ name: 'Ada' }`，你会看到类似：

```json
{ "name": "Ada" }
```

终端里若挂了 logger，还会有一行「用户已查询 Ada」。`/users/2` 若缓存里没有，会得到 `null`。

## 测试里换成假实现

正式代码推迟加载，冷启动更轻：

```typescript
user: () => import('./user.service.js'),
```

测试里要换成假实现时，可以写成异步工厂，直接返回类：

```typescript
user: async () => {
  return FakeUserService;
},
```

业务代码不要写成 `async () => { return UserService; }`。类已经跟着当前模块进内存了，懒加载形同虚设。正式环境一律 `() => import('./user.service.js')`；「直接返回类」只留给测试。loader 也不能直接传 `UserService` 这个类本身，类型上会拦住。

## 进程一起来就要就绪：eager

默认服务是懒加载的：第一次 `await services.xxx` 才实例化、跑 `onInit`。`eager` 里列出的名字会在 `combineServices` 返回前就建好——适合「进程一起来就要就绪」的业务 Service。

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

本地试跑、极简 CLI 可以不写 `eager`。若在 A 的 `onInit` 里要 `await services.user.xxx`，而 `user` 没进 `eager`，初始化会拖到第一次业务调用，启动阶段容易对不上时序。

数据库客户端不要放进这只袋。脚手架是模块级导出（例如 `export const prisma`），连接怎么管见 [Prisma](/zh/orm/prisma)、[Drizzle](/zh/orm/drizzle)、[Mongoose](/zh/orm/mongoose)。

## 不进服务袋、但要在关停时断开

有些连接不做成 `UserService` 这种类，而是模块级导出的客户端。启动时要连上，进程退出时要断开。这时用 `registerLifecycle`：调用时立刻跑 `onInit`，`WebApp` / `ConsoleApp` 关停时再跑 `onDestroy`。它从 `@aomex/common` 引入，不用另装包。

打开脚手架生成的 `src/services/prisma.service.ts`，文件末尾通常已经是这样（客户端怎么创建，见 [Prisma](/zh/orm/prisma)）：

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

上面这块贴在文件末尾；`prisma` 沿用本文件已经创建好的客户端。没有数据库脚手架时，也可以在自己的客户端文件里照这个形状登记。

`onInit` 失败时，这次登记不会生效，关停时也不会去跑 `onDestroy`。启动脚本里若自己 `await registerLifecycle(...)`，失败会直接抛出来。没有单独的「取消登记」方法。

## 大仓按域拆多只袋

业务按域拆多个 `combineServices` 即可。业务侧按域 `import` 对应袋：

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

入口里把会用到的袋都 import 一遍，这样启动时就会建袋，写了 `eager` 的服务也会就绪。类名以 `Service` 结尾时，[`createRemember`](/zh/core/cache#缓存装饰器) 等会用去掉后缀后的名字区分缓存键（`UserService` → `User`）。

服务之间互相调用：在类里 `import { services } from '@/services'`，再 `await services.other.method()`。

业务方法里反复「先读缓存、没有再算、再写入」时，用 [缓存](/zh/core/cache) 里的 `@remember`。路由怎么写薄，见 [接口路由](/zh/web/router)。
