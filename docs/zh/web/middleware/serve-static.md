---
outline: deep
---

# 静态资源

前端打包后的 `dist`、网站上的 `public` 图片、给用户下载的安装包，都是磁盘上的文件。静态资源中间件把某个目录映射成 HTTP：浏览器请求 `/hello.txt`，就从该目录里找出对应文件并送出。路径对不上任何文件时，它不报错，而是把请求交给后面的 API 路由。

`@aomex/serve-static` 的 `serveStatic()` 只服务你指定的根目录。不要把根目录指到项目根或 `node_modules`，否则源码和依赖可能被下载。已经有能跑的 [Web 应用](/zh/web/)。静态中间件通常挂在业务路由**前面**：先试文件，找不到再进 API。

若还没有只放公开文件的目录，在项目根目录新建 `public` 文件夹。下面先用它。

在项目根目录执行：

```bash
pnpm add @aomex/serve-static
```

## 先送出一个文件

在 `public` 里放一个文本，例如 `public/hello.txt` 里写 `world`。

打开 `src/web.ts`，把静态中间件挂在 `routers` 前面。`root` 必填，指向刚才那个目录：

```typescript
// src/web.ts
import { serveStatic } from '@aomex/serve-static';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    serveStatic({ root: './public' }), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

在项目根目录执行 `pnpm start`，然后：

```bash
curl -i http://localhost:3000/hello.txt
```

成功时状态码 200，body 是 `world`。响应头里通常还有 `Content-Type`、`Content-Length`、`Last-Modified`，以及默认的 `Cache-Control: public, max-age=0`。浏览器打开同一地址，也应看到 `world`。

再请求一个不存在的名字，例如 `/no-such.txt`：静态中间件不命中，请求会进路由。若路由也没有这条路径，你会看到应用的 404，而不是静态中间件自己编的页面。

只有 **GET** 和 **HEAD** 会去找文件。对 `/hello.txt` 发 POST，会跳过静态层，交给后面的路由。

中间件会拒绝明显不安全的路径：带 `..` 想走出 `root`、编码过的 `..`、路径里的空字节、以及路径中的点文件（如 `/.env`、`/.git/config`）。这些请求会当作未命中，继续往后走，而不是把文件内容送出。

`root: '.'` 或指到含 `node_modules`、`.env` 的目录，等于把不该公开的文件放到 HTTP 上。`root` 只指向 `public`、`dist` 或专门的下载目录。

把 `serveStatic` 挂到 `routers` **后面**时，若某条 API 已经把 404 送出，静态文件可能永远轮不到。静态目录在前、API 在后。

## 根目录：`root`

`root` 是磁盘上的起始目录。请求路径会拼到这个目录下面再找文件。

- 没有默认值，必须写。
- 相对路径相对于**进程当前工作目录**（一般是你执行启动命令的项目根）。写成 `'./public'` 时，请在项目根启动。
- 指错目录时，`/hello.txt` 会 404 或进到 API；指到项目根时，可能把不该下载的文件送出去。

```typescript
serveStatic({
  root: './dist',
}),
```

前端构建产物在 `dist` 时，把 `root` 改成 `'./dist'`，再请求 `/index.html` 或 `/`。

## 访问目录时的首页：`indexFile`

浏览器打开 `/` 或 `/docs/` 时，路径对应的是文件夹而不是某个文件。这时中间件会再拼接一个首页文件名。

- 默认：`'index.html'`。
- 入口叫 `app.html` 时改这个。
- 设成 `false`：不要自动找首页。访问目录会当作未命中，交给后面的路由。下载目录常用这个，避免误送 `index.html`。

入口不是 `index.html` 时：

```typescript
serveStatic({
  root: './public',
  indexFile: 'app.html',
}),
```

然后请求 `http://localhost:3000/`，应看到 `app.html` 的内容。文件不存在时，这次请求未命中。

下载目录不要首页：

```typescript
serveStatic({
  root: './downloads',
  indexFile: false,
}),
```

这时访问 `/` 不应返回某个 HTML，而应继续走后面的中间件或 404。

## 旁边已有 `.br` / `.gz`：`useCompressedFile`

构建工具有时会在 `app.js` 旁边再生成 `app.js.br`、`app.js.gz`。客户端声明能解对应编码时，直接送这些现成文件，比在 Node 里现场压缩更省 CPU。

- 默认：`true`。
- 查找顺序：客户端接受 `br` 且存在 `.br` 时用 Brotli；否则客户端接受 gzip 且存在 `.gz` 时用 gzip 预压文件。
- 边缘（Nginx / CDN）已经负责压缩，或目录里根本没有这些旁路文件时，可以关掉。关掉后只送原始文件，也不再去磁盘上探测 `.br` / `.gz`。

```typescript
serveStatic({
  root: './dist',
  useCompressedFile: false,
}),
```

验证：在 `dist` 放好 `app.js` 和 `app.js.br` 后，保持默认 `true`，执行：

```bash
curl -i -H 'Accept-Encoding: br' http://localhost:3000/app.js
```

命中 `.br` 时，响应头有 `Content-Encoding: br`。若只有 `.gz`、且客户端声明 gzip，你会看到 `Content-Encoding: gz`。关掉 `useCompressedFile` 后，同一请求应返回未带该编码头的原始 `app.js`。

静态层已经带上 `Content-Encoding` 时，后面的 [Compress](/zh/web/middleware/compress) 会跳过，避免压第二次。

## 缓存头：`cacheControl`

静态文件适合让浏览器缓存，但 HTML 入口和带 hash 的 JS 策略不同。`cacheControl` 用来写响应头 `Cache-Control`。说明见 [MDN：Cache-Control](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Reference/Headers/Cache-Control)。

不写 `cacheControl` 时，只要响应上还没有这个头，就会带上默认值：`public, max-age=0`。若前面的中间件已经写过 `Cache-Control`，静态层不会覆盖。

### 公开还是仅当前用户：`publicOrPrivate`

决定缓存是共享的还是只属于当前用户。

- `'public'`：浏览器和 CDN 等都可以存这份响应。
- `'private'`：只允许用户自己的浏览器缓存，代理不要存。带登录态、因人而异的文件用这个。
- 默认：`'public'`。

```typescript
serveStatic({
  root: './public',
  cacheControl: {
    publicOrPrivate: 'private', // [!code highlight]
  },
}),
```

`curl -i` 看 `Cache-Control`，应以 `private` 开头。公开的 JS / CSS 保持默认 `public` 即可。把用户下载的私有导出标成 `public`，CDN 可能把甲的文件缓存给乙。

### 缓存多久：`maxAge`

缓存多久后算过期。单位是**毫秒**。写出到响应头时会换成秒（`max-age`）。

- 默认：`0`。浏览器每次都可以再向服务器确认。
- 文件名里带内容 hash 的 JS / CSS（例如 `app.a1b2c3.js`）可以缓存很久。常见一天：`86_400_000` 毫秒。
- `index.html` 保持 0 或很小。入口若缓存一年，发版后用户仍打开旧壳。

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    maxAge: 86_400_000, // [!code highlight]
    immutable: true,
  },
}),
```

`curl -i` 应看到 `max-age=86400`（毫秒已换成秒）。把 `index.html` 也套上同样的长缓存，发版后就会出现「怎么刷新都是旧页面」。

### 未过期就别再问：`immutable`

告诉浏览器：在没过期之前，即使用户强制刷新，也不必再来问服务器这份文件变了没有。

- 默认：`false`。
- 带 hash 的静态资源，并且已经设了较长的 `maxAge` 时再开。
- 不要给 `index.html` 开。入口文件名不变、内容会变，标成 `immutable` 后，用户很难拿到新版本。

上面那份 demo 已经同时写了 `immutable: true`。成功时 `Cache-Control` 末尾有 `immutable`。

### 可以存，但每次先验证：`noCache`

名字容易误会：它**不是**「完全不缓存」，而是「可以存，但每次用之前都要向源站确认有没有更新」。

- 默认：`false`。
- HTML 入口希望浏览器每次都来验证时打开。
- 和 `noStore` 的差别：`noCache` 仍允许存副本；`noStore` 是根本不要存。

```typescript
serveStatic({
  root: './dist',
  cacheControl: {
    noCache: true, // [!code highlight]
  },
}),
```

响应头里应出现 `no-cache`。若你本意是「禁止缓存」，却只开了 `noCache`，浏览器仍可能留下副本，只是每次会再验证。

### 根本不要存：`noStore`

要求浏览器和代理都不要保存请求或响应的任何内容。

- 默认：`false`。
- 含敏感信息的下载、一次性文件时打开。
- 和长 `maxAge` 一起开会互相打架：一边说缓存一天，一边说不要存。敏感文件用 `noStore`，不要再配很长的 `maxAge`。

```typescript
serveStatic({
  root: './downloads',
  cacheControl: {
    noStore: true, // [!code highlight]
    publicOrPrivate: 'private',
  },
}),
```

`Cache-Control` 里应有 `no-store`。

同一目录里既有 `index.html` 又有带 hash 的 chunk 时，**不要**用同一份又长又 `immutable` 的 `cacheControl` 伺候所有文件。可以挂两次静态中间件、用不同 `root`，或把入口交给后面的路由单独送出并写短缓存。全站一套长缓存是发版后「用户还在旧页面」的常见原因。

## URL 和磁盘路径不一致：`formatPath`

网关或前端有时请求 `/assets/app.js`，文件却直接放在 `./dist/app.js`。`formatPath` 让你在查找前改写路径。

- 默认：不改，直接用请求路径。
- 函数参数是路径字符串和完整 `ctx`。返回新路径。
- 改写之后仍然不能逃出 `root`。写出 `..` 也会被拒绝。

```typescript
serveStatic({
  root: './dist',
  formatPath: (pathname) => { // [!code highlight]
    const trimmed = pathname.replace(/^\/assets/, '');
    return trimmed || '/';
  },
}),
```

请求 `/assets/app.js` 时应命中 `dist/app.js`。`formatPath` 写错前缀时，静态层全部未命中，请求落到 API，看起来像「静态文件中间件没挂上」。

## 单页应用刷新深链

前端路由是 `/users/1` 这种路径时，磁盘上并没有 `users/1` 这个文件。只挂 `serveStatic` 时，刷新深链会落到 API，得到 404。做法是：静态中间件仍放在路由前，处理真实存在的 JS / CSS；路由都未命中之后，再送一次 `index.html`。

同包还导出了 `send(ctx, options)`：找到文件并送出则返回 `true`，否则返回 `false`。选项和 `serveStatic` 相同。

```typescript
// src/web.ts（节选 mount）
import { middleware } from '@aomex/common';
import { send, serveStatic } from '@aomex/serve-static';
import { routers } from '@aomex/web';

mount: [
  serveStatic({ root: './dist' }),
  routers('./src/routers'),
  middleware.web(async (ctx) => { // [!code focus:11]
    const ok = await send(ctx, {
      root: './dist',
      formatPath: () => {
        return '/index.html';
      },
    });
    if (!ok) {
      ctx.throw(404);
    }
  }),
],
```

先确认 `dist/index.html` 和打包出的 JS 都在。浏览器打开 `/` 应看到前端页；再打开一个前端路由如 `/users/1` 并刷新，仍应回到同一份 `index.html`，而不是 API 的 404 JSON。`send` 失败又忘了 `ctx.throw(404)` 时，请求会空响应结束。

这段兜底要放在 `routers` **后面**，否则真正的 API 路径也可能被 `index.html` 抢走。

大流量生产常把静态交给 CDN / Nginx；Node 仍适合做兜底或内网。本地把 `serveStatic` 指向构建产物或 `public` 即可。条件缓存见 [ETag](/zh/web/middleware/etag)。
