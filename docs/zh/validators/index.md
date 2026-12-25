---
outline: deep
---

# 验证器

客户端、脚本、配置文件丢进来的数据，形状不一定对：页码可能是字符串 `'2'`，年龄可能写成 `'十八'`，JSON 里还可能夹着你没声明的键。**验证器**就是先按你写好的规则检查一遍，过关后再把值收成 TypeScript 能认的类型，后面的业务才能放心用。

日常你会碰到四步，和 [Zod 的入门](https://zod.dev/basics) 很像：先定义规则，再拿数据去验，失败时看错误，成功时拿到收窄后的类型。Web 的 `body()` / `query()`、Console 的 `options()`、OpenAPI 文档，通常共用同一套 `rule`。

若还没有项目，先按 [快速安装](/zh/starting/installation) 建一份。校验规则来自 `@aomex/common`。脚手架项目一般已经装好；若你是自己装依赖，在**项目根目录**执行：

```bash
pnpm add @aomex/common
```

## 数据进来时常常是什么样

假设你写了一个「创建用户」接口。如果不检查，业务里拿到的可能是：

```json
{ "name": "  Ada  ", "age": "18", "hack": true }
```

`age` 看起来像数字，其实是字符串；`name` 前后有空格；`hack` 是你没声明的键。后面算年龄、写库、回给前端时，都会出意外。

验证器按字段规则检查：能收的类型收好（例如 `'18'` 收成数字 `18`），丢掉没声明的键，失败就给出原因。形状检查做完之后，库存够不够、有没有权限、邮箱是否已注册，仍放在 action 或服务层。

## 定义规则

`rule` 从 `@aomex/common` 引入。`rule.string()` 表示这个字段要是字符串；后面还可以继续挂方法，例如 `.trim()` 去掉两端空格、`.length({ min: 1, max: 32 })` 限制长度。多个字段就写成一张字段表。

下面这段可以先贴到任意脚本里，用来感受规则长什么样。下一节会把它放进可跑的文件。

```typescript
import { rule } from '@aomex/common';

const userRules = {
  name: rule.string().trim().length({ min: 1, max: 32 }),
  age: rule.int().min(0).optional(),
};
```

- `rule.int()` 表示整数。默认（非严格）模式下，字符串 `'18'` 会收成数字 `18`。
- `.optional()` 表示 `age` 可以不传；不传时结果里是 `undefined`。可选、默认值这些写法见 [通用链式](./chain)。
- 没写进规则的 `hack` 默认丢掉。真要保留任意额外键，用 [rule.record()](./rules/record) 说清楚。

每个字段该选哪一种工厂，见 [验证器列表](./builtins)。一堆字段要反复用时，用 [schema](./schema) 收成一份，放在 `src/schemas/xxx.schema.ts`。

## 校验数据

`validate` 拿一份还不可信的数据，对照规则检查，通过后返回收窄后的值。这一步不用起 HTTP。

新建目录 `src/scripts/`（若还没有），再新建 `src/scripts/check-user.ts`，把下面整段贴进去：

```typescript
// src/scripts/check-user.ts
import { rule, validate } from '@aomex/common';

const input = { name: '  Ada  ', age: '18', hack: true };

const user = await validate(input, { // [!code highlight]
  name: rule.string().trim().length({ min: 1, max: 32 }),
  age: rule.int().min(0).optional(),
});

console.log(user);
```

在**项目根目录**执行（脚手架项目用 TypeScript 源码时，常用这条）：

```bash
node --import tsx/esm src/scripts/check-user.ts
```

终端里应看到类似：

```text
{ name: 'Ada', age: 18 }
```

`name` 两端空格没了，`age` 变成了数字，`hack` 不在结果里。漏写 `await` 时，你拿到的是 Promise，不是校验后的对象。脚本、单测、读配置文件时，用这种「不过关就停」即可。更多写法见 [手动校验](./validate)。

## 失败时看到什么

再故意把输入改坏，确认失败时长什么样。把 `check-user.ts` 改成：

```typescript
// src/scripts/check-user.ts
import { rule, validate } from '@aomex/common';

const input = { name: '  Ada  ', age: '18', hack: true }; // [!code --]
const input = { name: '', age: '十八' }; // [!code ++]

const user = await validate(input, { // [!code --]
  name: rule.string().trim().length({ min: 1, max: 32 }), // [!code --]
  age: rule.int().min(0).optional(), // [!code --]
}); // [!code --]
console.log(user); // [!code --]

try { // [!code ++]
  await validate(input, { // [!code ++]
    name: rule.string().trim().length({ min: 1, max: 32 }), // [!code ++]
    age: rule.int().min(0).optional(), // [!code ++]
  }); // [!code ++]
} catch (error) { // [!code ++]
  console.error(error); // [!code ++]
} // [!code ++]
```

再跑同一条命令。默认情况下 `validate` 会抛错，终端里能看到第一条失败原因（例如名字太短）。需要一次拿出全部原因时，见 [手动校验](./validate) 的 `throwOnError: false`。

字段规则写错类型（例如该用 `rule.int()` 却用了 `rule.string()`）时，合法输入也可能失败。

挂在 Web 路由上时，框架内部也是同一套检查：不过关自动 **422**，action 不会执行。想改成统一 JSON 错误信封，见 [错误格式](/zh/web/errors)。

## 推断类型

校验通过之后，返回值的类型跟着规则走。编辑器里把鼠标悬停在 `user` 上：`name` 是 `string`，`age` 是 `number | undefined`。没有 `hack`。

规则收成 [schema](./schema) 之后，类型写成 `Validator.Infer<typeof userSchema>`。路由上挂了同一份规则，`ctx.body` 会对齐这个类型，你不用在 action 里再手写一遍 `validate`。

## 挂到 Web 路由

HTTP 接口里，更常见的是在路由上挂校验中间件。`body()` 检查请求体：过关后 `ctx.body` 已经是收窄后的对象。查询参数用 `query()`，见 [查询字符串](/zh/web/query)；请求体细节见 [请求实体](/zh/web/body)。

确认 `src/web.ts` 里已经用 `routers('./src/routers')` 挂上路由（见 [Web 应用入口](/zh/web/)）。然后新建 `src/routers/users.router.ts`（文件名需要带 `.router.ts`，`routers()` 才会扫到）：

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:12]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1, max: 32 }),
      age: rule.int().min(0).optional(),
    }),
  ],
  action: async (ctx) => {
    const { name, age } = ctx.body;
    ctx.send(201, { name, age });
  },
});
```

在项目根目录启动（脚手架常用 `pnpm start`；若你按入门文档手敲，也可以）：

```bash
node --import tsx/esm --watch src/web.ts
```

另开一个终端，发一条合格请求：

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"  Ada  ","age":"18","hack":true}'
```

成功时状态码是 **201**，正文类似：

```json
{ "name": "Ada", "age": 18 }
```

再发一条不合格请求：

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"","age":"十八"}'
```

这时状态码是 **422**，action 不会跑。校验失败的文案语言跟应用的 `language` 走，见 [Web 应用入口](/zh/web/#language)。

路由文件名不是 `*.router.ts` 时，`routers()` 扫不到，请求会 404。没挂 `body()` 就去读 `ctx.body`，类型和运行时都不会按你的规则收窄。Web API 里能挂 `body()` / `query()` 时，优先挂中间件，类型和错误处理更统一。

## 按任务往下看

第一次先会 `validate` 或挂 `body()` 就够。后面按手头的事点开对应页：

| 你想做的事                          | 用什么                                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 单个字段选哪种规则                  | [验证器列表](./builtins)                                                                             |
| 可选、默认值、自定义断言、改写形状  | [通用链式](./chain)                                                                                  |
| 一堆字段要复用，或给 PATCH 派生一份 | [schema](./schema)                                                                                   |
| 脚本 / 测试里验一把                 | [手动校验](./validate)                                                                               |
| 嵌套对象、数组、元组、二选一        | [object](./rules/object) / [array](./rules/array) / [tuple](./rules/tuple) / [oneOf](./rules/one-of) |
| 从表结构生成校验                    | [Prisma](/zh/orm/prisma) / [Drizzle](/zh/orm/drizzle)                                                |
| 内置规则不够用                      | [自定义验证器](/zh/advanced/validator)                                                               |

`rule.any()` 能跑，但类型和 OpenAPI 都会变模糊。过渡期可以用，对外 API 尽快换成具体形状。
