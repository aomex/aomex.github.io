---
outline: deep
---

# 通用链式

`rule.int()`、`rule.string()` 决定「这个值是什么类型」。通用链决定另一类问题：能不能缺、能不能是 `null`、没传时给不给默认值、要不要更严、要不要再加一条自定义检查、要不要改写成另一种形状、OpenAPI 里怎么写说明。

专属方法（例如字符串的 `trim()`、整数的 `min()`）管的是该类型自己的约束，见 [验证器列表](./builtins) 各专页。本页讲几乎所有工厂都能挂的通用链。第一次写 `rule.string()`，见 [验证器](./)。

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  q: rule.string().trim().optional(),
});
```

这是列表接口最常见的组合：没传 `page` 时落到 `1`；`q` 可以不传。

链上常见结果可以先记住：

- `optional()` 之后，推断类型常见 `T | undefined`
- `default(...)` 之后，字段在类型上多半「一定有值」
- `nullable()` 允许 JSON 里的 `null`，和「没传」不是一回事
- `refine()` 只追加检查，推断类型不变
- `transform()` 的返回类型会替换字段类型
- `docs()` 只影响 OpenAPI，不改运行时校验

不是每个工厂都露出全部链。例如 `rule.file()` 没有 `default()` / `nullable()` / `refine()`；`rule.oneOf()` / `rule.anyOf()` / `rule.allOf()` 没有 `default()`；`rule.stream()` 没有 `default()`。以编辑器补全为准。

链的常见顺序：先写类型和专属约束，再写 `default` / `optional` / `nullable`，然后 `refine` / `transform`，最后 `docs`。`optional` / `nullable` 写在 `refine` 前面还是后面，决定空值会不会进入这次断言。

## optional()

字段可以不传。默认情况下，`undefined`、空串 `''`，以及未开 `nullable()` 时的 `null`，都会被当成「没给有效值」。开了 `optional()` 就通过，结果是 `undefined`。

列表筛选、PATCH 只改一部分字段、Console 可选参数，常用这一条。

```typescript
import { rule } from '@aomex/common';

// GET /users?q=ada —— q 可以完全不出现
rule.string().trim().optional();
```

已经写了 `default(...)` 时，一般不必再写 `optional()`：有默认值时，字段本来就可以不传。字符串若希望「空串也算有值」，用 [allowEmptyString()](./rules/string)。

[oneOf](./rules/one-of) / [anyOf](./rules/any-of) / [allOf](./rules/all-of) 开了 `optional()` 时，`''` 和（组合器自身未 `nullable` 的）`null` 会先交给子规则：子规则接受就保留原值；全部子规则都把该值当成没填，才收成 `undefined`。例如 `rule.oneOf([rule.literal(''), rule.int()]).optional()` 传入 `''` 仍得到 `''`。子规则已经把该值看成有值、但组合本身失败时（`oneOf` 命中多条），失败原样返回，不会收成缺省。

该必填的注册邮箱写成 `optional()`，客户端漏传也能过，业务里还要再判断一次。

## required()

`optional()` 的反向：再变回必填。草稿 schema 先 `partial()`，正式提交时再收紧时用它。

```typescript
import { rule } from '@aomex/common';

const title = rule.string().optional();
title.required();
```

字段上已有 `default(...)` 时，再调 `required()` 通常不会去掉默认值：缺省仍走默认。

PATCH 草稿直接当正式提交规则用，漏传字段也能进库。正式提交前对需要的字段调 `required()`。

## nullable()

允许 JSON 里的 `null`，并和「没传」分开。开了 `nullable()` 之后，`null` 是合法值；没开时，`null` 常常被当成「空」。

PATCH 里「传 `null` 表示清空，不传表示不改」时用它。

```typescript
import { rule } from '@aomex/common';

rule.string().nullable().optional();
```

这时三种输入的结果是：

- 传 `'Ada'` → `'Ada'`
- 传 `null` → `null`（业务里按「清空」处理）
- 不传 → `undefined`（业务里跳过该字段）

只开 `nullable()`、不开 `optional()` 时，字段仍是必填，只是允许值为 `null`：

```typescript
import { rule } from '@aomex/common';

rule.int().nullable();
```

只用 `optional()`、不开 `nullable()`，客户端传 `null` 往往过不了或被收成「没传」，清空字段会失败。

## default(值 | () => 值)

没传或值为空时改用默认值，字段变为非必填。默认值补上之后，仍会按当前规则检查，也会再走后面的 `refine()`。

分页、排序、新建资源的初始状态常用它。默认值也可以是函数，校验当下再调用，适合「当前时间」。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1); // [!code highlight]
rule.enum(['asc', 'desc']).default('desc');
rule.date().default(() => {
  return new Date();
});
```

分页写成 `rule.int().min(1).default(1)` 后，客户端可以省略 `page`，`ctx.query.page` 仍是 `number`。日志里「客户端没传」会显示成默认值，排障时要记得。

默认值写成和字段对不上的类型（例如 `rule.int().default('1')` 在严格模式下），缺省请求会失败。默认值尽量写成该字段通过校验后的类型。

## strict(is?: boolean)

打开更硬的类型契约。常见效果是少做宽松转换：例如字符串 `'18'` 不再悄悄变成数字。不传参数时默认打开；传 `strict(false)` 可关掉。

JSON body 的契约很硬、希望客户端必须传数字而不是数字字符串时用它。query / 表单几乎全是字符串，常见做法是不开 `strict()`。

`strict()` 出现在这些工厂上：`rule.int()` / `rule.number()`、`rule.bigint()`、`rule.decimal()`、`rule.enum()`、`rule.object()`。`rule.string()` 等没有这条链。

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

这时传入 `'18'` 会失败，传入 `18` 才通过。

对象上开 `strict()`，主要是不再把 JSON 字符串解析成对象（除非你另外打开了对象自己的解析选项，见 [object](./rules/object)）：

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

枚举上开 `strict()`：枚举里若有数字或布尔，字符串形式不再先转换再对比。详见 [enum](./rules/enum)。

在 query 上给 `rule.int()` 链 `strict()`，常见结果是整页 422。

## refine(check, message?)

当前规则（含默认值）通过后，再跑一条自定义断言。回调返回 `true` 表示通过，返回 `false` 表示失败；推断类型不变。第二参可以是固定字符串，或按当前值生成文案的函数。不传时用框架默认文案（语言跟应用 `language` 走）。

内置链表达不了的检查，例如「必须以 `id_` 开头」、转换前后的业务不变量，放在这里。权限、配额仍放在 action / 服务层。

```typescript
import { rule } from '@aomex/common';

rule.string().refine((value) => {
  return value.length > 1;
}, '太短');
```

回调可以返回 `Promise`。前面的类型规则失败时，`refine` 不会执行。`default` 补上的值也要过 `refine`。

写在 `optional()` / `nullable()` **之后**时，空值（`undefined` / `null`）会进入断言；写在它们**之前**时，后加的空值层会截住空值，这次 `refine` 看不到空值。组合器子规则接受或转换后的值也会进入断言。

```typescript
import { rule } from '@aomex/common';

// optional 在前：没传时 refine 看到 undefined // [!code focus:12]
rule.string().optional().refine((value) => {
  return value === undefined || value.startsWith('id_');
});

// refine 在前：没传时 optional 截住，refine 不会跑
rule
  .string()
  .refine((value) => {
    return value.length > 0;
  })
  .optional();
```

失败文案按当前值生成：

```typescript
import { rule } from '@aomex/common';

rule.int().refine(
  (value) => {
    return value % 2 === 0;
  },
  (value) => {
    return `${value} 必须是偶数`; // [!code highlight]
  },
);
```

在 `refine` 里做查库、鉴权，失败路径和 HTTP 状态码会和普通校验失败缠在一起。形状检查留在验证器，业务判断留在 action。

## transform(fn)

校验（含默认值、写在它前面的 `refine`）成功后，再把值变成你要的形状。推断类型跟着返回值走。之后仍可继续 `refine()` / `transform()`；连续多次转换按调用顺序执行，后一次看到前一次的结果。回调可以返回 `Promise`。

query 收逗号分隔字符串、大小写归一、入口处转成业务需要的形状时用它。

```typescript
import { rule } from '@aomex/common';

rule.string().transform((s) => {
  return s.split(',').map((x) => {
    return x.trim();
  });
});
```

通过后的类型是 `string[]`，不再是 `string`。

可选字段转换时，注意 `undefined`：

```typescript
import { rule } from '@aomex/common';

rule.string().optional().transform((s) => {
  return s ?? '';
});
```

连续两次转换：

```typescript
import { rule } from '@aomex/common';

rule
  .string()
  .transform((s) => {
    return s.length;
  })
  .transform((n) => { // [!code highlight]
    return `n=${n}`;
  });
```

`transform()` 之后，类型上只剩 `refine` / `transform` / `optional` / `nullable` / `required` / `docs`。原来的 `length()`、`default()` 不再出现。要对转换前的值做断言，把 `refine` 写在 `transform` 前面；要对转换结果断言，写在后面。

```typescript
import { rule } from '@aomex/common';

rule // [!code focus:11]
  .string()
  .refine((value) => {
    return value.includes('@');
  })
  .transform((value) => {
    return value.toLowerCase();
  })
  .refine((value) => {
    return value.endsWith('.com');
  });
```

在 `transform` 里做权限、配额判断，失败时很难区分是「形状不对」还是「业务拒绝」。带 `transform` 的字段仍可 `schema.partial()`，见 [schema](./schema)。

## docs(schema, mode?)

把说明写进 OpenAPI 的 `description` / `example` 等字段。运行时校验不变。

对接前端、生成文档时需要可读的字段说明时用它。

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ description: '用户昵称', example: 'Ada' });
```

第二次调用默认和已有说明合并。要整份覆盖时传 `'replace'`：

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ title: 'Name' }, 'replace');
```

| 参数 | 什么时候用 |
| --- | --- |
| `mode: 'merge'`（默认） | 在已有 docs 上追加或覆盖同名键 |
| `mode: 'replace'` | 整份换成这一次传入的对象 |

`docs()` 能写的键是：`title`、`description`、`deprecated`、`example`、`externalDocs`。

只改 `docs()`、不改校验规则，文档好看但运行时仍按原来的规则拦请求。文档和规则要一起改。

## Validator.has(source, Type)

静态方法：探测一个验证器或字段表里，是否嵌套包含某一种验证器类。返回 `boolean`。写插件、代码生成时偶尔用。业务 action 里几乎不需要。

```typescript
import { Validator, rule, StringValidator } from '@aomex/common';

Validator.has(rule.string(), StringValidator);
Validator.has({ name: rule.string(), age: rule.int() }, StringValidator);
```

第一行检查单个验证器；第二行会走进字段表里的每一个字段，以及它们嵌套的子规则。

## 挂到路由上试一次

把分页默认值和可选搜索词挂到 query。确认项目已有 `src/web.ts` 和 `routers('./src/routers')`。新建 `src/routers/search.router.ts`：

```typescript
// src/routers/search.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/search', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      q: rule.string().trim().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, q: ctx.query.q });
  },
});
```

启动服务后请求：

```bash
curl -s 'http://localhost:3000/search'
curl -s 'http://localhost:3000/search?page=2&q=ada'
```

第一条应看到 `page` 为 `1`，`q` 为缺省。第二条应看到 `page` 为 `2`，`q` 为 `'ada'`。`page=0` 会 422。`partial` / `pick` / `extend` 见 [schema](./schema)；把链式规则挂到 body / query 见 [请求实体](/zh/web/body) 和 [查询参数](/zh/web/query)。
