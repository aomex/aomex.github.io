---
outline: deep
---

# 验证器列表

`rule.xxx()` 是「某一种字段该长什么样」的工厂。写 `rule.email()` 表示这个字段要是邮箱；写 `rule.int()` 表示要是整数。本页帮你按手头的事找到该用哪一个；选定之后点进专页，看这个工厂自己的方法（例如字符串的 `trim`、整数的 `min`）。

几乎所有工厂都能再挂 [通用链式](./chain)，例如 `optional()`、`default()`、`refine()`、`transform()`。专属方法和通用链能不能一起用，以编辑器补全为准。单个 `rule` 从哪引入、第一次怎么验，见 [验证器](./)。

```typescript
import { rule, schema } from '@aomex/common';

export const task = schema({
  email: rule.email(),
  page: rule.int().min(1).default(1),
  avatar: rule.file(),
});
```

上面三个字段覆盖大半日常：邮箱标识、分页整数、上传文件。其余按后面的任务表对号入座。

- `rule.file()` 只在 `@aomex/web` 项目里注册。纯 Console 入口一般没有这条。上传接口见 [文件上传](/zh/web/attach)。
- 组合类（`oneOf`、`array`、`tuple`…）通过后，类型是嵌套对象、元组或联合类型，见各专页。
- 没有现成工厂时走 [自定义验证器](/zh/advanced/validator)。对外 API 不要整份都写成 `rule.any()`。

分页常用 `default(1)`；PATCH 常用字段上的 `optional()`，或 schema 的 [partial](./schema)。

## 先写一份能跑的字段表

把常用工厂放进 schema，方便后面路由复用。新建 `src/schemas/signup.schema.ts`：

```typescript
// src/schemas/signup.schema.ts
import { rule, schema, type Validator } from '@aomex/common';

export const signupSchema = schema({ // [!code focus:6]
  email: rule.email(),
  password: rule.string().length({ min: 8, max: 128 }),
  age: rule.int().min(0).max(150).optional(),
  role: rule.enum(['member', 'admin']).default('member'),
});

export type Signup = Validator.Infer<typeof signupSchema>;
```

`Validator.Infer<typeof signupSchema>` 就是校验通过后的对象类型。`email` 是 `string`，`age` 是 `number | undefined`，`role` 一定有值（没传时落到 `'member'`）。

在脚本里验一把。新建 `src/scripts/check-signup.ts`：

```typescript
import { validate } from '@aomex/common';
import { signupSchema } from '@/schemas/signup.schema';

const data = await validate( // [!code highlight]
  {
    email: 'ada@example.com',
    password: 'correct-horse',
  },
  signupSchema,
);

console.log(data);
```

在项目根目录执行：

```bash
node --import tsx/esm src/scripts/check-signup.ts
```

成功时终端里能看到 `role: 'member'`，因为你没传 `role`，默认值补上了。脚本完整写法见 [手动校验](./validate)。

邮箱写成 `rule.string().match(...)` 也能拦一部分，但专用的 `rule.email()` 报错和 OpenAPI 更准。对外资源 id 该用 `rule.uuid()` 时，不要只写裸的 `rule.string()`。

## 按任务找工厂

| 你要做… | 先去 |
| --- | --- |
| 用户名、备注、搜索词 | [`rule.string()`](./rules/string) |
| 分页、数量、自增 id | [`rule.int()`](./rules/int) |
| 金额、比率（小数） | [`rule.decimal()`](./rules/decimal) 或 [`rule.number()`](./rules/number) |
| 开关、是否同意协议 | [`rule.boolean()`](./rules/boolean) |
| 注册邮箱、登录账号 | [`rule.email()`](./rules/email) |
| 回调 URL、跳转链接 | [`rule.url()`](./rules/url) |
| 资源 id（UUID / ULID） | [`rule.uuid()`](./rules/uuid) · [`rule.ulid()`](./rules/ulid) |
| 生效时间、预约时段 | [`rule.date()`](./rules/date) |
| 固定枚举（角色、状态） | [`rule.enum()`](./rules/enum) · [`rule.literal()`](./rules/literal) |
| JSON body 嵌套对象 | [`rule.object()`](./rules/object) 或字段表字面量 |
| 标签列表、批量 id | [`rule.array()`](./rules/array) |
| 按位置异构数组（起止对、argv） | [`rule.tuple()`](./rules/tuple) |
| 动态键配置袋 | [`rule.record()`](./rules/record) |
| 支付方式 / Webhook 多形态 | [`rule.oneOf()`](./rules/one-of) · [`rule.anyOf()`](./rules/any-of) |
| 头像、附件 multipart | [`rule.file()`](./rules/file) + [文件上传](/zh/web/attach) |
| 大整数、哈希串、IP | [`rule.bigint()`](./rules/bigint) · [`rule.hash()`](./rules/hash) · [`rule.ip()`](./rules/ip) |
| Buffer / Uint8Array / 流式字段 | [`rule.buffer()`](./rules/buffer) · [`rule.uint8array()`](./rules/uint8array) · [`rule.stream()`](./rules/stream) |
| 实在不想约束（过渡） | [`rule.any()`](./rules/any) |

金额、余额对精度敏感时用 `rule.decimal()`。普通计数、分页用 `rule.int()` 即可。

## 几个容易选错的例子

整数分页。query 里传来的常常是字符串 `'2'`，默认会收成数字：

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
```

开关。表单里常见 `'true'` / `'1'`，`rule.boolean()` 默认会收成真假值：

```typescript
import { rule } from '@aomex/common';

rule.boolean().default(false);
```

嵌套资料。字段表里可以直接写裸对象，效果等同再包一层 `rule.object(...)`：

```typescript
import { rule, schema } from '@aomex/common';

export const profileSchema = schema({
  name: rule.string().trim().length({ min: 1 }),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
    city: rule.string().optional(),
  },
});
```

标签列表：

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string().trim());
```

二选一（例如 id 可以是数字或 UUID 字符串），见 [oneOf](./rules/one-of)：

```typescript
import { rule } from '@aomex/common';

rule.oneOf([rule.int(), rule.uuid()]);
```

一个接口里全是 `rule.any()` 只适合临时联调。通过后类型几乎帮不上忙，OpenAPI 也写不清契约。

## 工厂分组（备查）

**文本与数字：** [string](./rules/string) · [number](./rules/number) · [int](./rules/int) · [bigint](./rules/bigint) · [decimal](./rules/decimal) · [boolean](./rules/boolean)

**时间与标识：** [date](./rules/date) · [email](./rules/email) · [url](./rules/url) · [uuid](./rules/uuid) · [ulid](./rules/ulid) · [ip](./rules/ip) · [hash](./rules/hash)

**枚举与字面量：** [enum](./rules/enum) · [literal](./rules/literal)

**结构：** [object](./rules/object) · [record](./rules/record) · [array](./rules/array) · [tuple](./rules/tuple) · [buffer](./rules/buffer) · [uint8array](./rules/uint8array) · [stream](./rules/stream)

**组合：** [oneOf](./rules/one-of) · [anyOf](./rules/any-of) · [allOf](./rules/all-of) · [any](./rules/any)

**Web：** [file](./rules/file)
