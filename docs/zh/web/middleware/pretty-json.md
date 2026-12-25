---
outline: deep
---

# 美化 JSON

接口默认返回的 JSON 往往挤成一行。开发时在浏览器或 `curl` 里看这样的 body，很难找到某个字段。美化 JSON 就是把同一份数据改成带缩进、换行的文本，Content-Type 仍是 JSON，字段一个不少。

`@aomex/pretty-json` 的 `prettyJson()` 在路由写完响应之后，把 JSON body 格式化成可读文本。生产环境默认不要全站打开：缩进会让体积明显变大。公开接口也不该靠一个 query 参数把响应放大。已经有能跑的 [Web 应用](/zh/web/)，以及一条会 `ctx.send({ ... })` 的路由。中间件挂在 `src/web.ts` 的 `mount` 里，不熟先看 [中间件](/zh/core/middleware)。

在项目根目录执行：

```bash
pnpm add @aomex/pretty-json
```

## 开发时挂上，curl 应看到缩进

`prettyJson()` 不传参数时，**默认就会美化**（`enable` 默认为 `true`，每级缩进 2 个空格）。本地图省事可以直接挂无参调用。更稳妥的做法是按环境打开，避免这份配置原样进生产。

打开 `src/web.ts`：

```typescript
// src/web.ts
import { prettyJson } from '@aomex/pretty-json';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    prettyJson({ // [!code focus:4]
      enable: process.env['NODE_ENV'] !== 'production',
      query: 'pretty',
    }),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

准备一条返回对象的路由，例如打开或新建 `src/routers/demo.router.ts`：

```typescript
// src/routers/demo.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/demo/user', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

在项目根目录执行 `pnpm start`。`NODE_ENV` 不是 `production` 时：

```bash
curl -s http://localhost:3000/demo/user
```

成功时应看到类似：

```json
{
  "id": 1,
  "name": "Ada"
}
```

而不是 `{"id":1,"name":"Ada"}`。浏览器直接打开这个地址，页面上也是带缩进的文本。

`prettyJson()` 不往 `ctx` 上加字段。只有框架认为是 JSON 的 body 才会被改写。对象模式的可读流也会被美化；普通字节流（例如你把已经 stringify 过的文本当流送出）不会被美化。值为 `undefined` 的字段在 JSON 里本来就会被丢掉，美化后同样不会出现。

把中间件挂到 `routers` **后面**时，路由已经把紧凑 JSON 送出，body 不会再被改，你仍看到一行。

`prettyJson()` 默认是开启的。生产忘了关 `enable`，大列表的响应可能变成紧凑 JSON 的好几倍。上线前用 `curl` 看一眼生产配置下的 body 是不是又挤回一行。

## 全站开关：`enable`

`enable` 决定「不看 query 时，要不要美化」。

- 默认：`true`。
- 只在你自己电脑上跑、并且能接受更大的 body 时，可以保持 `true`。
- 生产，或任何会被别人访问的环境，改成 `false`。关掉之后，还可以靠下面的 `query` 按需打开。

生产关掉全站美化：

```typescript
prettyJson({
  enable: false,
  query: 'pretty',
}),
```

重启后再 `curl` `/demo/user`，body 应回到一行。若仍带缩进，检查进程的 `NODE_ENV` 是不是根本没设成 `production`，或 `query` 被误触发了。

## 地址后面加参数才美化：`query`

`query` 是查询字符串里的**参数名**。请求的 query 里**出现这个键**时，即使 `enable` 是 `false`，也会美化。不要求写成 `?pretty=true`，`?pretty` 即可。

- 默认：不配。不配时，光在地址后面加 `?pretty` **没有效果**。
- 生产全站关闭、只给内部排查留一个开关时再配，例如访问 `/internal/debug/state?pretty`。
- 公开路由不要靠这个开关当正式能力：任何人都能加上这个参数，把响应撑大。

```typescript
prettyJson({
  enable: false,
  query: 'pretty',
}),
```

```bash
curl -s "http://localhost:3000/demo/user"
curl -s "http://localhost:3000/demo/user?pretty"
```

第一条应是一行；第二条应带缩进。参数名必须和 `query` 的值完全一致：配了 `'pretty'`，写成 `?Pretty` 或 `?format=pretty` 都不会生效。

## 缩进用几个空格：`spaces`

`spaces` 是每一级缩进用几个空格，对应把对象格式化成 JSON 文本时的缩进宽度。

- 默认：`2`。
- 团队约定 4 空格，或你希望更紧 / 更宽时再改。
- 改大只会让 body 更长，不会改变字段。

```typescript
prettyJson({
  enable: true,
  spaces: 4,
}),
```

再请求 `/demo/user`，`"id"` 前面应是 4 个空格，而不是 2 个。`spaces: 0` 时几乎看不出美化效果，一般保持 2 或 4。

美化后的 body 更长。[Compress](/zh/web/middleware/compress) 能再压回去一部分，但根源仍是 pretty 把文本撑开了。生产不要指望「先美化再压缩」当作对外接口的默认形态。本地可以 `enable: true`，或全站关闭、只用 `?pretty`；生产用 `enable: false`。JSON 业务形态见 [约束响应](/zh/web/response)。
