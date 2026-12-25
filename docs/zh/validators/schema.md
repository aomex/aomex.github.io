---
outline: deep
---

# schema

同一组字段（用户、订单、分页）往往会在注册、登录、PATCH、测试里反复出现。`schema` 把这些字段收成一份可复用单元，约定放在 `src/schemas/xxx.schema.ts`。路由上写 `body(schema)` / `query(schema)`，测试里写 `validate(input, schema)`，规则和 `Validator.Infer` 类型都只维护一处。

单个 `rule.xxx()` 怎么写，见 [验证器](./)。字段上的 `optional` / `default` 等仍是 [通用链式](./chain)；本页讲 schema 自己身上的方法。

## 先收成一份用户 schema

新建 `src/schemas/user.schema.ts`：

```typescript
// src/schemas/user.schema.ts
import { schema, rule, type Validator } from '@aomex/common';

export const userSchema = schema({ // [!code focus:6]
  id: rule.int(),
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
  password: rule.string().length({ min: 8 }),
});

export type User = Validator.Infer<typeof userSchema>;
```

`schema({ ... })` 的参数是字段表。嵌套的裸对象也会收进去，效果等同内层再包 `rule.object(...)`：

```typescript
import { schema, rule } from '@aomex/common';

export const userWithProfileSchema = schema({
  name: rule.string(),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
  },
});
```

`Validator.Infer<typeof userSchema>` 就是校验通过后的对象类型。路由上挂了同一份 schema 之后，`ctx.body` 应对齐这个类型。

用脚本确认能跑。新建 `src/scripts/check-user-schema.ts`（完整写法见 [手动校验](./validate)）：

```typescript
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const user = await validate(
  {
    id: 1,
    name: ' Ada ',
    email: 'ada@example.com',
    password: 'correct-horse',
  },
  userSchema,
);

console.log(user);
```

在项目根目录执行：

```bash
node --import tsx/esm src/scripts/check-user-schema.ts
```

成功时 `name` 会是去掉空格后的 `'Ada'`。

## 挂到注册接口

注册时客户端不该传主键 `id`。先 `omit('id')` 派生一份，再挂到 `body()`。打开或新建 `src/routers/users.router.ts`：

```typescript
// src/routers/users.router.ts
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.post('/register', {
  mount: [body(userSchema.omit('id'))], // [!code highlight]
  action: async (ctx) => {
    ctx.send(201, {
      name: ctx.body.name,
      email: ctx.body.email,
    });
  },
});
```

启动服务后：

```bash
curl -i -X POST http://localhost:3000/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","password":"correct-horse"}'
```

成功时状态码 **201**。漏传 `email` 或密码太短会 **422**。

注册接口直接 `body(userSchema)`，客户端还必须传 `id`，或者你在业务里再丢掉它，契约和实现容易漂。创建用的形状单独派生一份。

Web 路由里能挂 `body` / `query` 就挂中间件。报错文案语言跟应用 `language` 走，见 [Web](/zh/web/#language) · [Console](/zh/console/#language)。

## schema 上的方法

`pick` / `omit` / `extend` / `partial` / `required` 都会产出**新的** schema，原来那份不变。OpenAPI 组件名也不会自动带到派生结果上；要进组件库，每一份形状自己再 `asName(...)`。

| 方法                                                          | 什么时候用                                       |
| ------------------------------------------------------------- | ------------------------------------------------ |
| `schema({ ... })`                                             | 第一次把字段收成单元                             |
| `asName('User')`                                              | OpenAPI `components.schemas` 里要用 `$ref`       |
| `pick('email', 'password')`                                   | 登录只要两个字段                                 |
| `omit('password')`                                            | 对外资料、注册不让传 `id`                        |
| `extend({ nickname: rule.string() })` / `extend(otherSchema)` | 在已有形状上加字段                               |
| `extend('name', (v) => { return v.trim(); })`                 | 改已有字段的链（trim、optional、换成别的验证器） |
| `partial()` / `partial('name')`                               | PATCH、草稿                                      |
| `required()` / `required('name')`                             | 草稿变正式提交                                   |

键名可以逐个传入，也可以放进一个数组：`pick('id', 'name')` 与 `pick(['id', 'name'])` 等价。`omit` / `partial` / `required` 同样支持这两种写法。

### asName(name)

给这份 schema 起一个 OpenAPI 组件名。不调用时，生成文档往往按内容内联展开。名称不会传到后面的 `pick` / `omit` / `extend` / `partial` / `required` 结果。

把 `src/schemas/user.schema.ts` 改成：

```typescript
// src/schemas/user.schema.ts
import { schema, rule, type Validator } from '@aomex/common';

export const userSchema = schema({
  id: rule.int(),
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
  password: rule.string().length({ min: 8 }),
}); // [!code --]
}).asName('User'); // [!code ++]

export const publicUserSchema = userSchema.omit('password').asName('PublicUser'); // [!code ++]

export type User = Validator.Infer<typeof userSchema>;
```

生成 OpenAPI 后（见 [生成OpenAPI](/zh/openapi/)），文档里应能看到名为 `User`、`PublicUser` 的组件。只给 `userSchema` 起名、派生结果不起名时，`PublicUser` 不会自动出现。

### pick / omit

`pick` 只留下点名的字段；`omit` 去掉点名的字段。

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('email', 'password');
userSchema.omit('password');
```

登录路由可以这样挂：

```typescript
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.post('/login', { // [!code focus:8]
  mount: [body(userSchema.pick('email', 'password'))],
  action: async (ctx) => {
    ctx.send({
      email: ctx.body.email,
    });
  },
});
```

这时 `ctx.body` 只有 `email` 和 `password`。

### extend

在已有 schema 上追加或覆盖字段。同名时以这次传入的为准。你可以传字段表、另一份 schema，或「字段名 + 回调」改写已有字段。

先加字段。新建 `src/schemas/account.schema.ts`：

```typescript
// src/schemas/account.schema.ts
import { schema, rule } from '@aomex/common';

export const accountSchema = schema({
  email: rule.email(),
  password: rule.string().length({ min: 8, max: 128 }),
}).asName('Account');

export const registerSchema = accountSchema.extend({
  nickname: rule.string().trim().length({ min: 1, max: 32 }), // [!code highlight]
});
```

传入另一份 schema：

```typescript
import { schema, rule } from '@aomex/common';
import { accountSchema } from '@/schemas/account.schema';

const profileSchema = schema({ // [!code focus:5]
  nickname: rule.string().trim().length({ min: 1, max: 32 }),
});

export const registerSchema = accountSchema.extend(profileSchema);
```

已有字段只要加 `trim`、改成 `optional`、或整段换成别的验证器时，用字段名 + 回调。回调的入参仍是该字段原来的验证器，返回值决定新类型：

```typescript
import { userSchema } from '@/schemas/user.schema';

export const trimmedUserSchema = userSchema.extend('name', (v) => { // [!code highlight]
  return v.trim();
});

export const softNameSchema = userSchema.extend('name', (v) => {
  return v.optional();
});
```

只能映射 schema 里已经有的键；回调必须返回验证器。改完后若要进 OpenAPI 组件库，再 `asName(...)`。

### partial / required

`partial()` 把字段变成可选，适合 PATCH：没传的键结果里是 `undefined`，业务里跳过即可。无参表示全部字段；也可以只点名其中几个。

`required()` 是反向操作。字段上已有 `default` 时，收紧后缺省仍走默认值。含 `transform` 的字段也可以 `partial()` / `required()`。

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('name', 'email').partial();
```

PATCH 路由：

```typescript
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.patch('/users', { // [!code focus:9]
  mount: [body(userSchema.pick('name', 'email').partial())],
  action: async (ctx) => {
    ctx.send({
      name: ctx.body.name,
      email: ctx.body.email,
    });
  },
});
```

请求 `PATCH /users` 且 body 为 `{ "name": "Bea" }` 时，`ctx.body.email` 是 `undefined`。

草稿收回正式提交：

```typescript
import { userSchema } from '@/schemas/user.schema';

const draftSchema = userSchema.partial();
draftSchema.required();
draftSchema.required('name', 'email');
```

PATCH 仍用全部必填的 `userSchema`，客户端改一个字段也得把所有字段再传一遍。

## 列表示例：分页 query

多个列表接口共用分页时，把 query 字段收到 schema。新建 `src/schemas/list-query.schema.ts`：

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
  q: rule.string().trim().optional(),
});
```

路由里：

```typescript
import { query, Router } from '@aomex/web';
import { listQuerySchema } from '@/schemas/list-query.schema';

export const router = new Router();

router.get('/users', { // [!code focus:10]
  mount: [query(listQuerySchema)],
  action: async (ctx) => {
    ctx.send({
      page: ctx.query.page,
      pageSize: ctx.query.pageSize,
      q: ctx.query.q,
    });
  },
});
```

`page` / `pageSize` 有默认值，客户端可以省略。日志里「未传」会显示成默认值。脚本、单测里跑同一套 schema，见 [手动校验](./validate)。对象、数组、元组、二选一见 [object](./rules/object) / [array](./rules/array) / [tuple](./rules/tuple) / [oneOf](./rules/one-of)。
