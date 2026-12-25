---
outline: deep
---

# 异步链路追踪

访问日志只会告诉你这一条请求花了 800ms。要找出**哪几个 await 吃了时间**，需要在本请求里把各段耗时收成一棵树。`@aomex/async-trace` 做的就是这件事：适合慢接口排查、Service 里一串 IO 剖分。日常增删改查不必默认依赖它。

若你要的是跨多个服务的标准全链路，用 [OpenTelemetry](https://opentelemetry.io/docs/)（业界通用的追踪与指标方案）。本包更轻，只覆盖当前 Node 进程里的异步调用树，不替代分布式追踪。访问日志只记总耗时，见 [访问日志](/zh/web/middleware/access-log)；本页负责拆子步骤。项目已经有 [日志](/zh/core/logger) 的话，慢请求回调可以直接打进去。

## 安装

在项目根目录执行。peer 是 `@aomex/common`：

```bash
pnpm add @aomex/async-trace @aomex/common
```

脚手架若在创建项目时勾选了 async-trace，通常已经装好，并且 `src/middleware/trace.md.ts` 里已有慢请求回调（默认超过 1 秒才打）。没有就按下面从零挂。

## 全请求包一层

`traceMiddleware` 给每一次请求开一棵根节点。第一个参数是这棵树的标签，会出现在 `toStack` 文本里。第二个参数可选：请求结束后的回调，适合只打慢请求再交给日志。

**新建**（或打开脚手架已有的）`src/middleware/trace.md.ts`：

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

打开 `src/web.ts`，把中间件挂进 `mount`，放在 `routers` **之前**，这样整段路由都在这棵树里：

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

`traceMiddleware` 是 mixin 中间件，可以直接放进 Web mount；Console 的指令 mount 同样能挂。某一组 API 慢、不想全站开销时，挂到那个 [Router](/zh/web/router) 的 `mount` 即可。中间件顺序见 [Web 应用](/zh/web/)、手写中间件见 [自定义中间件](/zh/advanced/middleware)。

挂了之后，请求里可用 `ctx.asyncTrace.record`（具体字段按类型提示来）。根记录要等后面的任务结束后才会生成，所以不要在 action 开头就当它已经有完整耗时。没挂却指望 `ctx.asyncTrace` 时，类型和运行时都不会有根记录；要么挂中间件，要么只用局部 `traceBlock`。

生产环境全量打栈、不设阈值会有运行时开销。在 callback 里按 `duration` 或采样再写日志。上面例子只打超过 500 毫秒的请求。

## 怎么确认做成了

先启动：

```bash
pnpm start
```

找一条会变慢的接口（或临时在 action 里 `await` 一个超过 500ms 的等待），打一次请求。终端里应出现类似：

```text
request: 812ms
    loadUser: 640ms
```

没有慢请求时不会打这棵树。阈值太低会刷屏，太高则排障时看不到。

## Service 里剖分热点

全请求只能看到总耗时。要拆哪一次查库慢，在 Service 里用 `traceBlock` 包住一段 await。嵌套后 `toStack` 打出来是缩进结构。第一个参数是标签，第二个是要跑的异步函数，第三个可选回调能拿到这一段的记录。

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

只想在算完后自己处理这一段记录时，传第三个回调：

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

`traceBlock` 的返回值就是你在第二参里 `return` 的值，用法和直接 `await` 那段逻辑一样。

## 给类方法加装饰器

类方法里多个 await 时，装饰器比手写 `traceBlock` 干净。方法必须是 **async**。未传 label 时默认类似 `ClassName.methodName`；若类上有去掉 `Service` 后缀的名字，会用那个短名，看栈时好认。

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

标签写成固定字符串：

```typescript
@traceMethod('load-user')
async load() {
  return [];
}
```

按参数生成标签，或在方法结束后看这一段耗时：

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

`@traceMethod` 只包这一次方法调用。方法内部再 `await` 的 `traceBlock` / `asyncTrace.run` 会成为它的子节点。

## 在已有的树里再开子节点：run

`asyncTrace.run(label, callback)` 在已开启的树里再开子节点。没挂全站 `traceMiddleware`、只在某段逻辑里剖分时也可以单独用。回调会收到子节点 `id`，便于和 `getRecord` 对照。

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

`run` 的返回值就是回调的返回值。回调抛错时，这段记录会带上 `error`，异常继续往外抛。

## 把记录打成缩进文本：toStack

请求结束或慢路径回调里拿到记录后，用 `toStack` 打成缩进文本。第一个参数是记录数组；第二个是每一级缩进的空格数，默认 `4`；第三个是当前层级，一般不用传。

```typescript
import { asyncTrace, type AsyncTraceRecord } from '@aomex/async-trace';
import { logger } from '@/services/logger.service';

function logSlow(record: AsyncTraceRecord) {
  if (record.duration > 500) {
    logger.warn(asyncTrace.toStack([record], 2)); // [!code highlight]
  }
}
```

默认 4 格缩进：

```typescript
logger.warn(asyncTrace.toStack([record]));
```

记录里一般有 `id`、`label`、`start`、`end`、`duration`（毫秒）、`parent`、`children`、`error`。排障时盯 `duration` 和 `label` 就够的情况很多。

## 按 id 取回记录：getRecord

`run` 的回调会收到这段的 `id`。树还没被收走时，可以用 `asyncTrace.getRecord(id)` 取回对应记录。若取到的是**根**记录，会从内部列表里拿掉，避免越积越多。日常更常见的是用 `traceMiddleware` / `traceBlock` / `traceMethod` 的回调，不必自己 `getRecord`。

```typescript
import { asyncTrace } from '@aomex/async-trace';

await asyncTrace.run('once', async (id) => {
  const current = asyncTrace.getRecord(id);
  return current.label;
});
```

`asyncTrace.records` 是尚未收成树的记录列表，框架收尾时会整理。业务代码不要依赖它做持久化。

访问日志记总耗时，链路追踪拆子步骤。日志里带上 `requestId` 见 [日志 · withBindings](/zh/core/logger#请求级上下文withbindings)。本包不替代 OpenTelemetry 等分布式 trace，跨服务还得用标准方案。
