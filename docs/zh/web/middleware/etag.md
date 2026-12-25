---
outline: deep
---

# ETag

浏览器或网关再次来取同一份内容时，没必要每次都把完整 body 传一遍。[ETag](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Reference/Headers/ETag) 是响应里的一枚「内容指纹」。客户端下次带上 `If-None-Match`；若指纹没变，服务端只回 **304**、不带 body，省带宽。

`@aomex/etag` 的 `etag()` 会在成功的 GET / HEAD / QUERY 响应上自动写 `ETag`。业务仍照常 `ctx.send`。适合公开配置、版本信息这类短时间几乎不变的接口；每个用户都不同的订单列表，算指纹往往帮不上忙。已经有能跑的 [Web 应用](/zh/web/) 和一条 GET 路由。全局中间件挂在 `src/web.ts` 的 `mount` 里，不熟先看 [中间件](/zh/core/middleware)。若全站开了 [响应体套壳](/zh/web/envelope)，先看后面「套壳会去掉 ETag」。

在项目根目录执行：

```bash
pnpm add @aomex/etag
```

## 挂上之后，第二次请求应变 304

把 `etag()` 挂在 `routers` 前面。它会等路由把响应写好，再决定要不要补 `ETag`、要不要改成 304。

```typescript
// src/web.ts
import { etag } from '@aomex/etag';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    etag(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

准备一条几乎不变的接口。打开或新建 `src/routers/config.router.ts`：

```typescript
// src/routers/config.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/api/config', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send({ app: 'demo', version: '1.0.0' });
  },
});
```

在项目根目录执行 `pnpm start`（没有这个脚本时，用 [Web 应用入口](/zh/web/) 里的启动命令）。先打一次，把响应头里的 `ETag` 记下来（下面的值每次内容不同都会变，以你机器上看到的为准）：

```bash
curl -i http://localhost:3000/api/config
```

成功时类似：

```http
HTTP/1.1 200 OK
ETag: "d~xxxxxxxx"
```

再带上刚才的指纹：

```bash
curl -i -H 'If-None-Match: "把上一次的 ETag 整段贴过来"' http://localhost:3000/api/config
```

内容没变时，状态码是 **304**，body 为空。浏览器刷新时也会自动带 `If-None-Match`，所以本地调试时，Network 面板里有时只看到 304、看不到 JSON。这时硬刷新，或先不要挂 `etag()`。

`etag()` 不往 `ctx` 上加字段。下面这些情况**不会**改写响应：

- 状态码不是 2xx
- 方法不是 GET、HEAD、QUERY（POST 改数据后仍返回完整 body）
- 没有 body
- 路由已经自己写了 `ETag`（保留你写的值，304 仍按你的指纹判断）
- body 是没有磁盘路径的普通流（算不出稳定指纹）

从磁盘读出的文件流会带上弱校验指纹（值前面有 `W/`）。

把 `etag()` 挂到 `routers` **后面**时，路由已经结束，指纹补不上，`curl` 里看不到 `ETag`。

## 套壳会去掉 ETag

全站开了 [响应体套壳](/zh/web/envelope) 时，套壳会改写 body，并把外层状态改成 200。body 已经不是当初那份内容，框架会**去掉原来的 ETag**，避免客户端拿旧指纹来对上新外壳。

需要条件缓存的接口：确认指纹是在套壳**之后**的最终 body 上算的，或者对该出口跳过套壳。业务路由优先用 `response({ skipEnvelope: true })`，详见套壳页和 [约束响应](/zh/web/response)。漏了这一步时，你会看到接口明明挂了 `etag()`，响应里却没有 `ETag`，也永远 304 不了。

## 弱校验：`weak`

`weak` 决定指纹是「强校验」还是「弱校验」。弱校验的 `ETag` 以 `W/` 开头。弱校验表示「意思一样就可以当成没变」，不要求每一个字节都相同。`etag()` 只有这一个选项。

- 默认：`false`（强校验）。从磁盘读出的文件流除外，那种响应默认就是弱校验。
- 动态拼出来的 JSON，只要语义没变就可以 304，或你明确希望全站都用弱校验时，再打开。
- 内容差一个字节就不能 304 时，保持默认。

```typescript
// src/web.ts 的 mount
mount: [
  etag({ weak: true }), // [!code highlight]
  routers('./src/routers'),
],
```

再 `curl -i` 一次 `/api/config`，`ETag` 应以 `W/` 开头，例如 `W/"d~xxxxxxxx"`。把这个值放进 `If-None-Match`，内容未变时仍应 304。

`weak: true` 不会让 POST 开始写 ETag，也不会给 404 补指纹。个性化接口全站强开 ETag，只会多耗 CPU，304 命中率仍然很低。

## 和压缩、静态文件排在一起

静态目录、压缩、ETag 经常一起出现。压缩会改写 body，静态文件可能已经带了自己的缓存头。挂载顺序会影响「指纹是对着哪一份 body 算的」。改完后用真实请求核对：第一次有没有 `ETag`，第二次带 `If-None-Match` 是否 304，体积是否符合预期。

一种常见排法是先挂 `etag()`，再挂压缩和静态（以你 `curl` 到的 304 和体积为准）。`compress`、`serveStatic` 要单独安装，见 [压缩](/zh/web/middleware/compress) 和 [静态文件](/zh/web/middleware/serve-static)：

```typescript
// src/web.ts 的 mount 示例
import { compress } from '@aomex/compress';
import { etag } from '@aomex/etag';
import { serveStatic } from '@aomex/serve-static';
import { routers } from '@aomex/web';

mount: [
  etag(), // [!code highlight]
  compress(),
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
],
```

本地调试 JSON 总被 304 挡住时，可以只在生产挂 ETag（`process.env` 用下标）：

```typescript
mount: [
  ...(process.env['NODE_ENV'] === 'production' ? [etag()] : []),
  routers('./src/routers'),
],
```

大流量也可以把缓存交给 CDN。应用内 ETag 适合你还想自己控制 304 语义的时候。生产对静态、半静态接口建议开；高度个性化的 API 不必对全站强上。本地调试被 304 挡住时先不挂，或硬刷新后再看 JSON。
