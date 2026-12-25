---
outline: deep
---

# 路径参数

`/users/42` 里的 `42` 是路径参数：它写在 URL 路径中间，用来指出「这一个」资源。路由写成 `/users/:id` 之后，匹配到的这一段会先以**字符串**出现在 `ctx.request.params` 里。

在路由 mount 里挂 `params()`，用 [验证器](/zh/validators/) 做类型和范围校验。通过之后，业务里用 `ctx.params`。形态不合法返回 **422**；形态合法但库里没有这个人，再由你在 action 里返回 **404**。路径模板怎么写（`:id`、可选段、通配），见 [接口路由 · 路径写法](/zh/web/router#路径写法rou3)。服务还没起来时，先看 [Web 应用入口](/zh/web/) 和 [接口路由](/zh/web/router)。`params()` 从 `@aomex/web` 导入，`rule` 从 `@aomex/common` 导入，不必另装包。

## 把 /users/:id 收成数字

新建 `src/routers/user.router.ts`（已有该文件时，把这条路由追加进去）：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

function findUser(id: number) {
  return users.find((item) => {
    return item.id === id;
  });
}

router.get('/users/:id', { // [!code focus:15]
  mount: [
    params({
      id: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { id } = ctx.params;
    const user = findUser(id);
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

`:id` 能匹配任意一段文字，但这不代表它是合法 id。范围、是否为整数，交给验证器。形态错用 **422**，查无此人再用 **404**，否则监控会把「id 写错了」统计成「资源不存在」。

`if (!user)` 之后还要用到 `user` 时，写成 `return ctx.throw(...)`。只 throw、不 return 的话，后面的代码在类型上仍可能把 `user` 当成空值。

启动服务后：

```bash
curl http://localhost:3000/users/1
curl http://localhost:3000/users/ab
curl http://localhost:3000/users/99
```

第一条返回 Ada 的 JSON。第二条 `ab` 不是整数，**422**。第三条形态合法但列表里没有，**404**。若路径写成 `/user/1`（少了 s），路由根本匹配不上，也是 404，但那是「没有这条路由」，params() 不会执行。

挂上 `params({ id: rule.int().min(1) })` 之后，`ctx.params.id` 是 number。路由模板里的名字和 schema 的键必须一致：路由写 `:userId`，schema 也要写 `userId`。没挂 params() 时，值仍是字符串，`"42"` 和 `42` 在比较时容易混。

::: warning
不要在 query 里再传一份 id、并以 query 为准。路径和 query 不一致时，缓存、权限和日志会对不上。
:::

## UUID，以及一条路径上的多个参数

对外 id 是 UUID 时，用 `rule.uuid()`，避免把任意字符串当成合法主键。UUID 是什么、还有哪些写法，见 [rule.uuid()](/zh/validators/rules/uuid)。

把下面整段贴进 `src/routers/user.router.ts`（可替换本页第一条的 `/users/:id`）：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: '550e8400-e29b-41d4-a716-446655440000', name: 'Ada' },
];

router.get('/users/:id', { // [!code focus:16]
  mount: [
    params({
      id: rule.uuid(),
    }),
  ],
  action: async (ctx) => {
    const user = users.find((item) => {
      return item.id === ctx.params.id;
    });
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

```bash
curl http://localhost:3000/users/550e8400-e29b-41d4-a716-446655440000
curl http://localhost:3000/users/1
```

第一条应返回 Ada 的 JSON。第二条 `1` 不是 UUID，**422**。

一条路径里有多个占位时，在**同一个** `params({ ... })` 里声明所有键，键名必须和路由模板一致：

```typescript
router.get('/users/:userId/posts/:postId', {
  mount: [
    params({
      userId: rule.int().min(1),
      postId: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { userId, postId } = ctx.params;
    ctx.send({ userId, postId });
  },
});
```

访问 `/users/1/posts/9`，响应里两个字段都是数字。`/users/ab/posts/9` 会 **422**。漏写其中一个键，那个值不会出现在 `ctx.params` 里。

## 多个路由共用同一份 id 规则

`:id` 在多个路由里重复出现时，把 params 形状抽到 schema 文件，和 body / query 复用是同一套路。以后把 int 改成 uuid，只改 schema 一处。

```typescript
// src/schemas/user-id-param.schema.ts
import { schema, rule } from '@aomex/common';

export const userIdParamSchema = schema({
  id: rule.uuid(),
});
```

```typescript
// src/routers/user.router.ts
import { params, Router } from '@aomex/web';
import { userIdParamSchema } from '@/schemas/user-id-param.schema';

export const router = new Router();

router.get('/users/:id', { // [!code focus:6]
  mount: [params(userIdParamSchema)],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

用真实 UUID 访问，例如 `/users/550e8400-e29b-41d4-a716-446655440000`，应 200；用 `/users/1` 则 422。

挂上 params() 之后，生成 OpenAPI 时这些字段会标成路径参数，并且是必填（字段若写了 `optional()`，则按可选处理）。

## 可选段没有 id 时怎么办

路由写成 `:id?`、`:path*` 时，匹配结果里**可能没有这个键**。schema 里对应字段要 `.optional()`（或给 `default`），否则「没带这段」的合法请求会在校验时变成 422。

把下面这条追加到本页第一条 demo 的 `src/routers/user.router.ts` 里，文件里要留着 `users` 和 `findUser`：

```typescript
router.get('/users/:id?', {
  mount: [params({ id: rule.int().min(1).optional() })], // [!code highlight]
  action: async (ctx) => {
    if (ctx.params.id == null) {
      ctx.send(users);
      return;
    }
    const user = findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

`/users` 列出全部；`/users/1` 返回一个人；`/users/ab` 仍是 422。

`:path+` 表示至少一段，字段一般必填。`:path*` 允许零段，字段同样用 `optional()`。路径模板怎么写、和写死的路径谁优先，见 [接口路由 · 路径写法](/zh/web/router#路径写法rou3)。

校验失败文案的语言跟 [WebApp.language](/zh/web/#language) 走。成功体和 404 怎么声明，见 [约束响应](/zh/web/response)。
