---
outline: deep
---

# 怎么选文档 UI

OpenAPI 契约生成之后，你还需要一个给人看的页面。aomex 提供三套文档页插件，读的是**同一份**契约（落盘的 `openapi.json` / YAML，或运行时 `generateOpenapi`）。差别在阅读体验，以及能不能在页内试调。

三套分别是：

- [Swagger UI](https://swagger.io/tools/swagger-ui/)：老牌操作台，能 Try it out。接入见 [Swagger UI](/zh/openapi/swagger-ui)。
- [Redoc](https://redocly.com/docs/redoc)：长文说明书，**不能**页内试调。接入见 [Redoc UI](/zh/openapi/redoc-ui)。
- [Scalar](https://github.com/scalar/scalar)：阅读和试调放在同一页。接入见 [Scalar UI](/zh/openapi/scalar-ui)。

契约怎么生成，见 [生成OpenAPI](/zh/openapi/)。本页帮你选定一套（或几套并存）。装包、改前缀、生产关闭，进各 UI 专页按步骤做。还没生成过契约时，先做 [生成OpenAPI](/zh/openapi/)，否则文档页没有内容可读。

## 三套差在哪

| | [Swagger UI](/zh/openapi/swagger-ui) | [Redoc UI](/zh/openapi/redoc-ui) | [Scalar UI](/zh/openapi/scalar-ui) |
| --- | --- | --- | --- |
| 默认前缀 | `/swagger` | `/redoc` | `/scalar` |
| 页内试调 | 有（Try it out） | 没有 | 有 |
| 阅读体验 | 偏操作台，字段密 | 左侧导航、长文友好 | 现代排版，读和调兼顾 |
| 典型读者 | 开发、QA 联调 | 产品、对接方、交接文档 | 既要读又要随手打接口 |
| 包名 | `@aomex/swagger-ui` | `@aomex/redoc-ui` | `@aomex/scalar-ui` |
| 官方入口 | [Swagger UI](https://swagger.io/tools/swagger-ui/) | [Redoc](https://redocly.com/docs/redoc) | [Scalar](https://github.com/scalar/scalar) |

三套都是普通 Web 中间件：挂上就出页面，不改变业务路由上 `ctx` 的类型。全站开了 [响应体套壳](/zh/web/envelope) 时，文档页会跳过套壳。

## 按你现在要做的事来选

| 你现在在干嘛 | 优先选 | 原因 |
| --- | --- | --- |
| 本机 / 内网点开就调接口 | Swagger 或 Scalar | 页内能发真实请求。团队熟 Try it out 就 Swagger；想要更新一点的界面就 Scalar |
| 给对接方一份说明书网址 | Redoc | 长文、字段折叠更清爽。对方不能在页里试调 |
| 对外打印或滚动阅读的 API 说明 | Redoc | 阅读体验更好 |
| 新人先读再试 | Scalar，或 Redoc + Swagger 并存 | 一套页里读完再试；或把「读」和「调」拆成两个链接 |
| 旧项目同事只会 Swagger | 继续 Swagger | 不必为了换皮推倒重来 |
| 产品要读、研发要调 | 并存，前缀分开 | 同一份契约喂多套 UI |

拿不准时：开发期先挂 **Scalar** 或 **Swagger** 之一就能干活；对外说明再加 **Redoc**。没有必须三选一——契约只有一份。脚手架默认挂 Scalar。

## 先挂一套看效果

选定之后，到对应专页从安装做到打开浏览器。这里用 Scalar 走一遍最短路径，确认「挂上就能打开」。

在项目根目录：

```bash
pnpm add @aomex/scalar-ui
```

确认项目根已有 `openapi.json`（没有就先 `pnpm aomex openapi`）。打开 `src/web.ts`：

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

浏览器打开 [http://localhost:3000/scalar](http://localhost:3000/scalar)。能看到接口列表，就说明契约已经被 UI 读到了。然后到 [Scalar UI](/zh/openapi/scalar-ui) 把前缀改成随机串，并按环境加上 `enable`。

换成 Swagger 或 Redoc 时，把包装成 `@aomex/swagger-ui` / `@aomex/redoc-ui`，打开 `/swagger` 或 `/redoc`。完整步骤仍以各专页为准。

## 试调和阅读不是同一件事

**页内试调**指：在浏览器里填参数、带鉴权、打到真实（或网关后的）服务。Swagger 与 Scalar 有；Redoc **没有**。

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
不要让 QA 或对接方把 Redoc 当成能点 Try it out 的 Swagger。链接发错时，对方只能读不能调，会误以为接口坏了。
:::

另外几件容易配错的事：

- 文档 UI **不是**鉴权方案。公网暴露等于交出 API 地图；能试调的还会交出试调入口。
- 默认 `/swagger`、`/redoc`、`/scalar` 很好猜。`uriPrefix` 建议带随机串，并配合 `enable`、内网或网关。细则见各 UI 专页。
- 动态 `openapi: () => { return generateOpenapi(...) }` 必须传入与线上一致的 `app`，鉴权和套壳才不会和真环境两套。

## 同站并存

三套（或任意两套）可以挂在同一个 `WebApp` 上。**前缀必须分开**，契约可以共用一个文件。

先按需要安装对应的包，再改 `src/web.ts` 的 `mount`：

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

`pnpm start` 后分别打开三个前缀。三页都应能列出同一批接口。两个插件写成同一个 `uriPrefix` 时，后挂上的会抢路由。

生产只对内网开放、或按 IP / token 开关时，三套的 `enable` 可以写成同一套判断（复制或抽成函数），避免漏关其中一套。

## 契约从哪来

| 契约从哪来 | 适合 UI 怎么读 |
| --- | --- |
| CI 执行 `pnpm aomex openapi` 落盘 | 三套都写 `openapi: './openapi.json'`（或 yaml）。改路由后记得重新落盘 |
| 运行时 `generateOpenapi` | `openapi: () => { return generateOpenapi({ routers, app, docs }); }`。省文件，必须传同一份 `app` |
| 只给对接方静态站 | 往往只要 Redoc + 落盘文件；试调入口放内网 |

文档站每次打开都扫全站路由会费 CPU。生产对外页多数用**落盘 + UI 读文件**；开发期用动态生成更省事。完整落盘流程见 [生成OpenAPI](/zh/openapi/)。

## 选定之后

| 问题 | 答案 |
| --- | --- |
| 只要一个、要能试调 | Scalar 或 Swagger |
| 只要一个、只要好看的说明书 | Redoc |
| 产品读、研发调 | Redoc +（Swagger 或 Scalar） |
| 团队已有 Swagger 书签或录屏 | 先别换，加 Redoc / Scalar 即可 |
| 担心公网被扫 | 随机 `uriPrefix` + `enable`，三套同样处理 |

装好之后的配置、生产 `enable`、随机前缀示例：

- [Swagger UI](/zh/openapi/swagger-ui)
- [Redoc UI](/zh/openapi/redoc-ui)
- [Scalar UI](/zh/openapi/scalar-ui)

分组和长说明见 [Tags 分组](/zh/openapi/tags) · [Markdown 文案](/zh/openapi/markdown)。
