---
outline: deep
---

# 安全报文 Helmet

别的站点把你的页面嵌进 iframe、浏览器按内容乱猜文件类型、跳转时把完整 URL 带给第三方——这些都靠响应里的 **安全头** 告诉浏览器该怎么处理。少了它们，点击劫持、MIME 嗅探更容易发生。

[helmet](https://helmet.js.org/) 就是专门写这些头的中间件。`@aomex/helmet` 把它接到 aomex 的 Web 中间件上，选项形状与上游 [`HelmetOptions`](https://helmetjs.github.io/) 一致。Helmet **不管跨域**：跨域仍要单独配 [CORS](/zh/web/middleware/cors)。

还没有能跑起来的 HTTP 服务时，先看 [Web 应用入口](/zh/web/)。mount 就是把中间件挂到应用上，排队顺序见 [中间件](/zh/core/middleware)。本页改 `src/web.ts`。

## 装包

在项目根目录执行：

```bash
pnpm add @aomex/helmet
```

`@aomex/helmet` 依赖项目里已有的 `@aomex/web` 和 `@aomex/common`。装完后 `package.json` 的 `dependencies` 里应能看到它。

## 先挂上默认整包

无参 `helmet()` 会按上游默认写一组浏览器安全头。有 HTML、管理后台、文档站时，把它放进 `WebApp` 的 `mount`，并且放在 `routers('./src/routers')` **前面**，这样 404、校验失败这些响应也会带上安全头。

打开 `src/web.ts`，补上 import，并把 `helmet()` 挂到 `mount` 最前（保留你原来的 `logger` / `language` / `proxyIP`）：

```typescript
// src/web.ts
import { helmet } from '@aomex/helmet';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    helmet(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

脚手架用 `pnpm start` 启动。没有这个脚本时，在项目根目录执行 `node --import tsx/esm --watch src/web.ts`。

打开浏览器开发者工具 → Network，点任意一条本站请求，看 **Response Headers**。默认整包大致会带上：

| 响应头 | 默认大致长什么样 | 它在防什么 |
| --- | --- | --- |
| `X-Content-Type-Options` | `nosniff` | 浏览器按声明的类型解析，不乱猜 MIME |
| `X-Frame-Options` | `SAMEORIGIN` | 别的站点不能把你的页面嵌进 iframe |
| `Referrer-Policy` | `no-referrer` | 跳转时不把完整来源 URL 带给对方 |
| `Cross-Origin-Opener-Policy` | `same-origin` | 隔离浏览上下文 |
| `Cross-Origin-Resource-Policy` | `same-origin` | 限制别的源读取你的资源 |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | 浏览器以后优先走 HTTPS |
| `Content-Security-Policy` | 一组默认 `*-src` 指令 | 限制页面能加载哪些脚本、图片等 |
| `Origin-Agent-Cluster` | `?1` | 按源隔离 agent cluster |
| `X-DNS-Prefetch-Control` | `off` | 关掉 DNS 预取 |
| `X-Download-Options` | `noopen` | 旧版 IE 下载后不直接打开 |
| `X-Permitted-Cross-Domain-Policies` | `none` | 限制 Adobe 跨域策略文件 |
| `X-XSS-Protection` | `0` | 关掉过时的 XSS 过滤器 |
| （去掉）`X-Powered-By` | 响应里不再出现 | 少暴露框架指纹 |

默认**不会**写 `Cross-Origin-Embedder-Policy`。需要时再打开，见下文。

纯 JSON API、前面网关已经统一加过头时，可以不挂 Helmet。有 H5 / 管理端时建议挂上。

Helmet 挂在 `routers` 后面时，路由没匹配到的 404 可能没有安全头。有文档站或 HTML 时，把 Helmet 放在最前面更稳。`helmet()` 返回普通 Web 中间件，不往 `ctx` 上挂业务字段。和 CORS 一起用时，两者都放在 `routers` 前即可。

## 选项怎么传

`helmet()` 的参数都可以不传：不传等于全部用上游默认。每一项都可以传 `false` 整段关掉；对象型选项还可以写成 `true`（按该项默认打开）或对象细调。

改完保存、再发一次请求，到 Network 对一下对应响应头。

### contentSecurityPolicy

写 `Content-Security-Policy`，限制页面能加载哪些脚本、样式、图片、接口。有前端页面时这是最常改的一项。

无参默认已经开了较严的 CSP。前端要从 CDN 拉脚本、或要从别的域名调接口时，按真实资源清单放行。Swagger / Redoc 这类文档页常用内联脚本，本地调试起不来时可以先关掉 CSP。

最简单是显式打开，或关掉：

```typescript
helmet({
  contentSecurityPolicy: true,
});
```

关掉 CSP：

```typescript
helmet({
  contentSecurityPolicy: false,
});
```

按资源收紧时传对象。指令名可用驼峰（`defaultSrc`）或短横线（`default-src`）。引号里的关键字要带引号，例如 `"'self'"`：

```typescript
helmet({
  contentSecurityPolicy: { // [!code focus:8]
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      scriptSrc: ["'self'", 'https://cdn.example.com'],
      connectSrc: ["'self'", 'https://api.example.com'],
    },
  },
});
```

对象里还有：

| 字段 | 做什么 | 默认 |
| --- | --- | --- |
| `directives` | 要写进 CSP 的指令表 | 与上游默认合并 |
| `useDefaults` | 是否先套上游默认指令，再用你的 `directives` 覆盖 | `true` |
| `reportOnly` | 为 `true` 时改发 `Content-Security-Policy-Report-Only`，只报告不拦截 | `false` |

先观察、不拦截时打开 `reportOnly`：

```typescript
helmet({
  contentSecurityPolicy: {
    reportOnly: true, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
    },
  },
});
```

不想用上游默认、自己写全套指令时：

```typescript
helmet({
  contentSecurityPolicy: {
    useDefaults: false, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
    },
  },
});
```

某条指令的值也可以是函数，按请求动态决定：

```typescript
helmet({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: [
        "'self'",
        (req) => {
          return req.headers.host === 'localhost:3000'
            ? "'unsafe-inline'"
            : "'self'";
        },
      ],
    },
  },
});
```

CSP 从严抄模板、却忘了放行真实 CDN / 脚本域名时，页面会白屏，控制台一堆 CSP 报错。生产为省事把 CSP 关掉，会放大内联脚本面。`useDefaults: false` 却漏写 `directives`（或漏掉必填的 `defaultSrc`）时，会在创建或首次请求时抛错。

本地少摩擦、上线再收紧，可以按环境切换：

```typescript
const security =
  process.env.NODE_ENV === 'production'
    ? helmet()
    : helmet({ contentSecurityPolicy: false });

// mount: [security, routers('./src/routers')]
```

| 环境 | 建议 |
| --- | --- |
| 生产（有管理端 / H5） | 开启，CSP 对照前端资源清单 |
| 生产（仅 JSON、无 HTML） | 可选；网关已统一加头时可省略 |
| 本地 | 文档站 / Swagger 可暂时 `contentSecurityPolicy: false` |

### crossOriginEmbedderPolicy

写 `Cross-Origin-Embedder-Policy`，要求页面嵌入的跨源资源明确允许被加载。**默认不写这个头。**

页面要开跨源隔离、或嵌入第三方 iframe / 跨源图片而对方没配合 CORP / CORS 时，再决定开不开、开成哪一档。纯 JSON API 一般不用动。

打开默认策略 `require-corp`：

```typescript
helmet({
  crossOriginEmbedderPolicy: true,
});
```

细调时传对象。`policy` 可选 `'require-corp'`、`'credentialless'`、`'unsafe-none'`：

```typescript
helmet({
  crossOriginEmbedderPolicy: {
    policy: 'credentialless', // [!code highlight]
  },
});
```

已经打开 `require-corp`、管理端又嵌了第三方组件时，控制台会报跨源嵌入失败。不需要隔离却改成 `unsafe-none`，等于主动放宽。

### crossOriginOpenerPolicy

写 `Cross-Origin-Opener-Policy`，隔离 `window.opener` 这类跨窗口引用。默认开启，策略为 `same-origin`。

登录用了弹出窗口 OAuth、或页面要和跨源窗口互相 `postMessage` 时，默认 `same-origin` 可能把弹窗切断：

```typescript
helmet({
  crossOriginOpenerPolicy: {
    policy: 'same-origin-allow-popups', // [!code highlight]
  },
});
```

`policy` 还可以是 `'same-origin'`、`'noopener-allow-popups'`、`'unsafe-none'`。整段关掉用 `false`。OAuth 弹窗登录后主窗口拿不到结果，多半是 COOP 太严。改完用 Network 确认头变成你写的策略。

### crossOriginResourcePolicy

写 `Cross-Origin-Resource-Policy`，限制别的源能不能把你的响应当图片、脚本等资源读走。默认开启，策略为 `same-origin`。

静态资源或字体要给另一个子域 / 合作方站点用时，默认会拦。可改成 `'same-site'` 或 `'cross-origin'`：

```typescript
helmet({
  crossOriginResourcePolicy: {
    policy: 'cross-origin', // [!code highlight]
  },
});
```

前端站点 `https://app.example.com` 去拉 `https://cdn.example.com` 的图，若 CDN 响应是 `same-origin`，浏览器会拒绝。改完看响应头是否已是你要的策略。整段关掉用 `false`。

### originAgentCluster

写 `Origin-Agent-Cluster: ?1`，请求浏览器按源隔离 agent cluster。默认开启。这一项没有对象细调，只能 `true` / `false`（不传等于开）。

```typescript
helmet({
  originAgentCluster: false,
});
```

一般保持默认即可。关掉后，响应里不再出现这个头。

### referrerPolicy

写 `Referrer-Policy`，控制跳转或加载子资源时，浏览器带多少来源信息。默认开启，策略为 `no-referrer`（不带来源）。

合作方要看来源域名做统计时，默认太严。可改成 `'strict-origin-when-cross-origin'` 等：

```typescript
helmet({
  referrerPolicy: {
    policy: 'strict-origin-when-cross-origin', // [!code highlight]
  },
});
```

`policy` 也可以是数组，按浏览器能识别的顺序回退，例如 `['no-referrer', 'strict-origin']`。整段关掉用 `false`。

可选 token：`'no-referrer'`、`'no-referrer-when-downgrade'`、`'same-origin'`、`'origin'`、`'strict-origin'`、`'origin-when-cross-origin'`、`'strict-origin-when-cross-origin'`、`'unsafe-url'`。

写成 `'unsafe-url'` 会把完整 URL（可能含查询参数里的 token）带给第三方。统计需要来源时，优先用较严的 origin 类策略。

### strictTransportSecurity

写 `Strict-Transport-Security`（HSTS），告诉浏览器：以后访问这个站点请直接走 HTTPS。默认开启。`maxAge` 为 `31536000` 秒（一年），并带 `includeSubDomains`。

站点还没全站 HTTPS、或子域仍有 HTTP 服务时，默认会把用户锁在 HTTPS 上，子域 HTTP 会打不开。这时先关 HSTS，或关掉 `includeSubDomains`。

```typescript
helmet({
  strictTransportSecurity: false,
});
```

细调时传对象。**`maxAge` 的单位是秒**，不是毫秒，也不是 `'1 hour'` 这种时长字符串：

```typescript
helmet({
  strictTransportSecurity: {
    maxAge: 15552000, // [!code highlight]
    includeSubDomains: true,
    preload: false,
  },
});
```

| 字段 | 做什么 | 默认 |
| --- | --- | --- |
| `maxAge` | 浏览器记住「必须 HTTPS」的秒数，范围 0～约 100 年 | `31536000` |
| `includeSubDomains` | 子域是否一并强制 HTTPS | `true` |
| `preload` | 是否声明加入浏览器 HSTS 预加载列表 | 不写则不加 |

旧名字 `hsts` 和 `strictTransportSecurity` 是同一项，只能写其中一个，两个都写会在创建时抛错。

本地 `http://localhost` 调试时，HSTS 头通常被浏览器忽略，所以本机不一定看得到效果；一旦用 HTTPS 域名访问，浏览器会记住。还没全站 HTTPS 就开很长的 `maxAge`，回滚 HTTP 会很痛。字段名写成 `maxage` 或 `includeSubdomains` 会直接抛错。

### xContentTypeOptions

写 `X-Content-Type-Options: nosniff`，禁止浏览器按内容猜测 MIME 类型。默认开启。没有对象细调。旧名字是 `noSniff`，和 `xContentTypeOptions` 只能写一个。

```typescript
helmet({
  xContentTypeOptions: false,
});
```

关掉后，响应里不再出现这个头。除非有非常特殊的兼容需求，否则保持默认。

### xDnsPrefetchControl

写 `X-DNS-Prefetch-Control`，控制浏览器要不要预先解析页面里的域名。默认开启，值为 `off`（不允许预取）。

你希望浏览器提前解析第三方域名、加快后续跳转时，把 `allow` 设为 `true`，头会变成 `on`：

```typescript
helmet({
  xDnsPrefetchControl: {
    allow: true, // [!code highlight]
  },
});
```

旧名字是 `dnsPrefetchControl`，只能写一个。整段关掉用 `false`，这时不写这个头。

### xDownloadOptions

写 `X-Download-Options: noopen`，针对旧版 IE：下载文件后不要直接在站点上下文里打开。默认开启。没有对象细调。旧名字是 `ieNoOpen`。

```typescript
helmet({
  xDownloadOptions: false,
});
```

现代浏览器基本忽略这个头；保持默认成本很低。

### xFrameOptions

写 `X-Frame-Options`，限制页面能不能被 iframe 嵌入。默认开启，`action` 为 `'sameorigin'`（只有同源页面能嵌）。

完全不允许被嵌时改成 `'deny'`。业务必须被指定站点嵌入时，单靠这个头不够，还要配合 CSP 的 `frame-ancestors`。

```typescript
helmet({
  xFrameOptions: {
    action: 'deny', // [!code highlight]
  },
});
```

旧名字是 `frameguard`，只能写一个。整段关掉用 `false`。管理端自己用 iframe 套了同源页面，却写成 `deny`，内页会空白。改完看响应头是 `DENY` 还是 `SAMEORIGIN`。

### xPermittedCrossDomainPolicies

写 `X-Permitted-Cross-Domain-Policies`，限制 Adobe Flash / PDF 等去读站点上的跨域策略文件。默认开启，`permittedPolicies` 为 `'none'`。

```typescript
helmet({
  xPermittedCrossDomainPolicies: {
    permittedPolicies: 'none', // [!code highlight]
  },
});
```

`permittedPolicies` 还可以是 `'master-only'`、`'by-content-type'`、`'all'`。旧名字是 `permittedCrossDomainPolicies`。现代站点几乎用不到 `'all'`；保持 `'none'` 即可。整段关掉用 `false`。

### xPoweredBy

从响应里拿掉 `X-Powered-By`，少暴露「这是什么框架」。默认开启（会删除该头）。没有对象细调。旧名字是 `hidePoweredBy`。

```typescript
helmet({
  xPoweredBy: false,
});
```

关掉后，Helmet 不再主动删除 `X-Powered-By`。若你的栈本来就不写这个头，Network 里本来也看不到。

### xXssProtection

写 `X-XSS-Protection: 0`，明确关掉浏览器里过时、有时反而添乱的 XSS 过滤器。真正的 XSS 防护靠 CSP 和输出转义。默认开启。没有对象细调。旧名字是 `xssFilter`。

```typescript
helmet({
  xXssProtection: false,
});
```

保持默认即可。不要指望这一项单独挡住 XSS。

## 和 CORS、文档站一起挂

有跨域前端、又有文档 UI 时，常见顺序是 CORS → Helmet → 文档 UI → 路由：

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { helmet } from '@aomex/helmet';
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors(),
    helmet({
      // 本地文档页若被 CSP 拦住，可先关掉；上线再按资源清单打开
      contentSecurityPolicy: process.env.NODE_ENV === 'production',
    }),
    swaggerUI({ openapi: './openapi.json' }),
    routers('./src/routers'),
  ],
});
```

文档 UI 的安装与挂载见 [Swagger UI](/zh/openapi/swagger-ui)、[Redoc UI](/zh/openapi/redoc-ui)。Cookie 登录还要再挂 [CSRF](/zh/web/security/csrf)。

改完后用浏览器打开一个页面路由和一个 JSON 接口，两边的 Network 都应能看到安全头。文档页脚本起不来时，先看控制台是不是 CSP 报错。

跨域见 [CORS](/zh/web/middleware/cors)，中间件挂载位置见 [中间件](/zh/core/middleware)。
