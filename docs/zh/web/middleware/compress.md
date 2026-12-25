---
outline: deep
---

# 响应压缩

接口一次返回很大的 JSON、报表或文本时，可以把响应体压小再发给浏览器，省带宽，弱网也更快看到结果。浏览器会在请求里带上 `Accept-Encoding`，声明自己能解开哪些算法；服务端选一种压完，并在响应头写上 `Content-Encoding`。

`@aomex/compress` 的 `compress()` 就做这件事。常见算法包括 gzip、Brotli（响应头里的 `br`）、zstd、deflate。客户端都支持时，优先顺序是 **zstd → br → gzip → deflate**。

**生产环境优先在 Nginx 或 CDN 上压缩**（Nginx 常见写法是 `gzip on;`，Brotli 要另开模块）。压缩很耗 CPU，放在网关更合适。只有本机直连 Node、前面没有反代、或网关暂时压不了某种编码时，再在应用里挂 `compress()`。应用和网关不要同时压同一条响应。已经有能跑的 [Web 应用](/zh/web/)，并且有一条会返回 JSON 的路由。`mount` 就是把中间件按顺序挂到 `WebApp` 上，不熟先看 [中间件](/zh/core/middleware)。

在项目根目录执行：

```bash
pnpm add @aomex/compress
```

## 先挂上，用大 JSON 看响应头

确认边缘**没有**在压同一条响应后，把 `compress()` 挂进 `src/web.ts` 的 `mount`。中间件会等后面的路由把 body 写好，再按 `Accept-Encoding` 决定压不压。业务照常 `ctx.send`，不必在 action 里判断 gzip。

```typescript
// src/web.ts
import { compress } from '@aomex/compress';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    compress(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

建议顺序：访问日志、[响应时间](/zh/web/middleware/response-time) 放前面；`compress()` 靠近路由，这样才能看到最终 body。挂到 `routers` **后面**时，路由已经把响应送出，压缩轮不到，响应头里不会出现 `Content-Encoding`。

默认小于约 1024 字节的 body 不会压。为了验证，在路由里返回一段明显超过 1KB 的 JSON。打开或新建 `src/routers/demo.router.ts`：

```typescript
// src/routers/demo.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/demo/large', { // [!code focus:8]
  action: async (ctx) => {
    const items = Array.from({ length: 80 }, (_, i) => {
      return { id: i, name: `item-${i}`, note: 'compress-demo-padding' };
    });
    ctx.send({ items });
  },
});
```

启动应用（脚手架常用 `pnpm start`）后：

```bash
curl -i -H 'Accept-Encoding: gzip' http://localhost:3000/demo/large
```

成功时响应头里有：

```http
Content-Encoding: gzip
Vary: Accept-Encoding
```

`curl` 默认不一定声明 gzip，上面这条加了 `Accept-Encoding`。若客户端什么编码都不接受，即使 body 很大也不会压，这时仍能看到 `Vary: Accept-Encoding`。浏览器 Network 面板里，同一条请求的 Size 一列，压缩后通常会小于未压缩时的体积。

`compress()` 会让后面的路由能写 `ctx.needCompress`：`true` 表示这条响应强制尝试压缩，`false` 表示这条不要压。不写则按阈值、类型、客户端能力自动判断。

下面这些情况**不会**压缩（响应头里看不到 `Content-Encoding`，或仍保持你原来写上的编码）：

- 没有 body，或状态码本身没有正文（例如 204）
- HEAD 请求
- 响应已经带了 `Content-Encoding`（例如静态文件已经送出预压产物）
- `Cache-Control` 含 `no-transform`
- Content-Type 是 `text/event-stream`（[SSE](/zh/web/sse)）。即使你写了 `ctx.needCompress = true` 也不会压，避免把事件流攒成一整块再送出

图片（如 `image/png`）默认不压。二进制下载若 Content-Type 是 `application/octet-stream`，默认可压类型判断会认为它可以压；不想压时用后面的 `filter`，或在该路由写 `ctx.needCompress = false`。

Nginx / CDN 已经 gzip 或 Brotli 时，应用里再挂 `compress()`，体积未必更小，CPU 和延迟却可能各算一份。两边只留一处。

## 小响应不要压：`threshold`

`threshold` 是「body 至少要有这么大才压」。太小的 JSON 压完往往更大或省不了多少，却白耗 CPU。

- 默认：`1024`。数字、或不带单位的字符串，单位都是 **byte**。也可以写 `'4kb'`、`'23kb'`、`'1mb'`。
- 导出、大列表可以加大。确认小响应也值得压时再减小（少见）。
- 只对**非流式** body 检查体积。文件流、未知长度的流不走这个门槛。
- `ctx.needCompress = true` 时，这条门槛会被跳过。

打开 `src/web.ts`，给已经挂上的 `compress()` 加上阈值：

```typescript
compress(), // [!code --]
compress({ // [!code ++]
  threshold: '4kb', // [!code ++]
}), // [!code ++]
```

用大约 2KB 的接口再请求：不应出现 `Content-Encoding`。把阈值改回默认或 `'1kb'`，同样的请求应重新出现压缩头。

阈值写得过大（例如 `'10mb'`）时，日常列表接口永远不压。写成无法解析的单位时，启动或首次压缩可能直接失败，按类型提示改回 `'4kb'` 这种写法。

## 只压某类响应：`filter`

`filter` 根据响应的 Content-Type 决定压不压。返回 `true` 才继续。

- 默认：按 [compressible](https://www.npmjs.com/package/compressible) 判断（文本、JSON、JavaScript 等为可压；常见图片、视频为不可压）。
- 只想压 JSON、放过其它文本，或默认把 `application/octet-stream` 当成可压、但你的下载接口不想压时，再写自己的函数。
- `ctx.needCompress = true` 时，**不会**再问 `filter`。`ctx.needCompress = false` 则整条跳过，也不问 `filter`。

```typescript
compress({
  threshold: '2kb',
  filter: (contentType) => { // [!code highlight]
    return contentType.includes('json') || contentType.startsWith('text/');
  },
}),
```

返回 JSON 的大接口应仍带 `Content-Encoding`。若某条路由把类型设成 `application/javascript`，按上面的函数就不会压。`filter` 写反（该压的返回了 `false`）时，Network 里 Size 不会变小，也没有 `Content-Encoding`。

## 单条路由强制开或关

全站规则照顾不到的出口，在 **action 里**改这一条，不要为了一条路由改全站 `filter`。

强制压缩（即使没达到 `threshold`）。打开 `src/routers/demo.router.ts`，追加：

```typescript
router.get('/demo/small-but-compress', {
  action: async (ctx) => {
    ctx.needCompress = true; // [!code highlight]
    ctx.send({ ok: true, note: 'short body' });
  },
});
```

若补全里看不到 `needCompress`，先确认 `compress()` 真的挂在全局 `mount` 里，并按 [应用入口](/zh/web/) 做了 `WebApp.Infer`。仍没有类型时，可以写成：

```typescript
import type { CompressProps } from '@aomex/compress';

(ctx as typeof ctx & CompressProps).needCompress = true;
```

某条下载或自定义流不要压：

```typescript
router.get('/demo/raw', {
  action: async (ctx) => {
    ctx.needCompress = false; // [!code highlight]
    ctx.send({ items: ['still-json-but-do-not-compress'] });
  },
});
```

`needCompress = false` 后，即使 body 很大、客户端支持 gzip，也不应出现 `Content-Encoding`。写成 `true` 却仍不压时，先看是不是 SSE、HEAD、已经带了编码、或客户端没声明支持的算法。

SSE 默认已经跳过，一般不用再写 `needCompress`。其它长连接分帧、你不希望被攒包的流，仍建议在该路由设 `false`。

## 关掉某一种算法，或改压缩参数

`zstd`、`br`、`gzip`、`deflate` 四个选项各自管一种算法：

- 不写：启用，并用该算法的默认参数（Brotli 默认质量偏快，避免把 CPU 打满）。
- 写成 `false`：禁用这种算法。客户端只接受被你关掉的算法时，会改用它还支持的下一种；一种都不剩就不压。
- 写成对象：把参数交给 Node 的压缩实现。字段与 [Node.js zlib](https://nodejs.org/api/zlib.html) 一致。不确定就保持默认，先用「关掉某算法」解决大多数问题。

边缘已经做了 Brotli、Node 里只想留 gzip，或某客户端对某算法有 bug 时，再关。确认 CPU 或体积有明确目标时再小步改参数。质量拉太高时，响应会变慢。

只要 gzip、关掉 Brotli 和 zstd：

```typescript
compress({
  threshold: '4kb',
  br: false, // [!code highlight]
  zstd: false, // [!code highlight]
}),
```

这时即使请求头是 `Accept-Encoding: br, gzip`，也应看到 `Content-Encoding: gzip`，而不是 `br`。

需要略调 gzip 级别时（数字越大通常越小越慢，具体范围以 Node 文档为准）：

```typescript
import zlib from 'node:zlib';
import { compress } from '@aomex/compress';

compress({
  gzip: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

Brotli 质量写在 `params` 里，同样先查 Node 文档再改：

```typescript
import zlib from 'node:zlib';

compress({
  br: { // [!code focus:5]
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
    },
  },
}),
```

zstd、deflate 的开关写法相同：`zstd: false`、`deflate: false`。写成对象时沿用该算法的默认参数，再按 Node 文档改字段：

```typescript
compress({
  zstd: false,
  deflate: false,
}),
```

```typescript
import zlib from 'node:zlib';

compress({
  zstd: {},
  deflate: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

把四种算法全设成 `false` 时，中间件仍会写 `Vary: Accept-Encoding`，但永远不会出现 `Content-Encoding`。这和「没挂 compress」不一样，却同样达不到省流量的目的。

## 和 ETag、静态文件一起用

[静态文件](/zh/web/middleware/serve-static) 若已经送出目录里的 `.gz` / `.br`，响应会带上 `Content-Encoding`，应用层 `compress()` 会跳过，避免压第二次。

与 [ETag](/zh/web/middleware/etag) 叠用时，压缩会改写 body。改完挂载顺序后，用真实请求看两件事：带 `If-None-Match` 时是否仍 304，以及体积是否变小。

本地直连 Node 可以挂 `compress()`。生产有 Nginx / CDN 时优先边缘压缩，应用层不要再挂。边缘暂时压不了时，再考虑应用内压缩，并关掉网关上的同类模块。
