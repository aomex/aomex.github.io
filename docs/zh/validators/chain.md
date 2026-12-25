---
outline: deep
---

# 通用链式

在任意 rule.xxx() 上挂**通用链**：管「传没传、能不能 null、要不要默认值、严不严、自定义断言、转不转形、文档怎么写」。和 trim、min 这类**专属**方法正交；专属见 [验证器列表](./builtins) 各专页。

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1),
  q: rule.string().trim().optional(),
});

// GET ?page=2&q=ada  → { page: 2, q: 'Ada' }（若你还链了 transform）
// GET 省略 page     → { page: 1, q: undefined }
```

分页默认值 + 可选搜索词，是你在项目里最常搭的第一种组合。

- optional() 之后，字段推断里常见 T | undefined；default(...) 之后多半是「必有值」，客户端没传也会落到默认。
- nullable() 会单独允许 null；和「没传」不是一回事，PATCH 清空字段时类型上是 null，不是 undefined。
- strict() 开着时，字符串 '18' 往往过不了 `rule.int()`；query 里几乎总是字符串进来，通常**不对 query 开 strict**。
- refine(fn) 在当前值通过校验后追加断言，**不改推断类型**。写在 optional() / nullable() 之后时，空值也会进断言。
- transform(fn) 的返回类型会替换字段类型——`rule.string().transform(...)` 之后推断的是 transform 的返回值，不是 string。连续多次 transform 按调用顺序执行。
- docs(...) **不改运行时类型**，只影响 OpenAPI 元数据。

个别组合类或 file 可能缺 default / strict，以专页为准。

下面每个方法都带「什么时候用」和可复制 demo；链的顺序可以先类型约束，再 default / optional，然后 refine / transform，最后 docs。optional / nullable 写在 refine 前面还是后面，决定空值会不会进这次断言。

### optional()

字段可以不传。undefined 和默认的空串 '' 往往会当成「空」——开了 optional 就通过，值是 undefined。

**什么时候用：** 列表筛选、PATCH 局部更新、Console 可选 flag。

```typescript
import { rule } from '@aomex/common';

// GET /users?q=ada —— q 可以完全不出现
rule.string().trim().optional();
```

已 [default(...)](#default值-值) 时一般不必再写 optional()——有 default 通常就够。字符串若要「空串也算有值」，用 [allowEmptyString()](./rules/string)。

[oneOf](./rules/one-of) / [anyOf](./rules/any-of) / [allOf](./rules/all-of) 开了 optional 时，`''` 和（组合器自身未 nullable 的）`null` 会先交给子规则：子规则接受就保留原值；全部子规则都把该值当成没填，才收成 undefined。例如 `rule.oneOf([rule.literal(''), rule.int()]).optional()` 传入 `''` 仍得到 `''`，不会变成 undefined。子规则已经把该值看成有值、但组合本身失败时（oneOf 命中多条），失败原样返回，不会吞成缺省。

### required()

optional() 的反向：再变回必填。

**什么时候用：** 草稿 schema partial() 之后，正式提交再收紧。

```typescript
import { rule } from '@aomex/common';

const title = rule.string().optional();
title.required();
```

若已有 default(...)，调 required() **通常不会**去掉默认——缺省仍走默认值。

### nullable()

允许 JSON 里的 null，和「没传」分开。

**什么时候用：** PATCH 里「传 null 清空，不传表示不改」。

```typescript
import { rule } from '@aomex/common';

rule.string().nullable().optional();
// null → 清空；没传 → undefined，业务里跳过该字段

rule.int().nullable();
```

未开 nullable 时，null 有时会被当成「空」处理，具体以类型提示为准。

PATCH 要清空字段用 nullable() 传 null；要表示「不改」靠没传 → undefined——别只用 optional() 却分不清两者。

### default(值 | () => 值)

没传或值为空时直接用默认，字段变为非必填；默认值本身**一般不再走一遍类型校验**。

**什么时候用：** 分页、排序、新建资源的初始状态。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1); // [!code highlight]
rule.enum(['asc', 'desc']).default('desc');
rule.date().default(() => {
  return new Date();
});
```

默认可以是函数，校验时再调用——适合「当前时间」、读配置。日志里「客户端没传」会显示成默认值，排障时要记得。组合器上的 default 同样先问子规则：子规则接受的 `''` / `null` 会保留，不会被默认值盖掉。default 补上的值仍会经过后面的 [refine](#refinecheck-message)。

### strict(is?: boolean)

更硬的类型契约：常见效果是少做宽松转换（比如字符串悄悄变数字）。

**什么时候用：** JSON body 契约很硬；**query / 表单**几乎全是字符串，常见做法是不开。

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
// '18' → 失败

rule.object({ id: rule.int() }).strict();
```

传 strict(false) 可关掉；不是每个工厂都有这条链（例如很多 boolean 场景不靠 strict）。

::: warning
query / 表单几乎全是字符串，在 query 上链 strict() 常见后果是整页 400。
:::

### refine(check, message?)

当前规则（含默认）通过后，再跑一条自定义断言。返回 `false` 则校验失败；**推断类型不变**。第二参可以是固定字符串，或按当前值生成文案的函数；不传时用「不符合自定义规则」。

**什么时候用：** 内置链表达不了的跨字段前检查、业务不变量（例如「结束时间晚于开始」、枚举子集）。权限、配额仍放 action / 服务层。

```typescript
import { rule } from '@aomex/common';

rule.string().refine((value) => {
  return value.length > 1;
}, '太短'); // [!code highlight]

rule.string().optional().refine((value) => {
  return value === undefined || value.startsWith('id_');
});
```

可以返回 Promise。前面的类型规则失败时，refine 不会执行。default 补上的值要过 refine。

写在 `optional()` / `nullable()` **之后**时，空值（undefined / null）会进入断言；写在它们**之前**时，后加的空值层会截住空值，这次 refine 看不到。组合器子规则接受或转换后的值也会进断言。

```typescript
import { rule } from '@aomex/common';

// optional 在前：没传时 refine 看到 undefined
rule.string().optional().refine((value) => {
  return value === undefined || value.length > 0;
});

// refine 在前：没传时 optional 截住，refine 不会跑
rule.string().refine((value) => {
  return value.length > 0;
}).optional();
```

### transform(fn)

校验（含默认、refine）成功后，再把值变成你要的形状；**推断类型跟着返回值走**。之后仍可继续 `refine()` / `transform()`；连续多次转换按调用顺序执行，后一次看到前一次的结果。

**什么时候用：** query 收 CSV、大小写归一化、入口处转成业务枚举。

```typescript
import { rule } from '@aomex/common';

rule.string().transform((s) => {
  return s.split(',').map((x) => {
    return x.trim();
  });
}); // [!code highlight]

rule.string().optional().transform((s) => {
  return s ?? '';
});

rule.string()
  .transform((s) => {
    return s.length;
  })
  .transform((n) => {
    return `n=${n}`;
  });
```

`transform()` 之后类型上只剩 refine / transform / optional / nullable / required / docs；原来的 `length()`、`default()` 不再出现。要对转换前的值做断言，把 refine 写在 transform 前面；要对转换结果断言，写在后面。

可以返回 Promise。别在 transform 里做权限、配额等业务判断——失败路径不清晰，留在 action / 服务层。带 transform 的 schema 做无参 [partial()](./schema#partial) 时可能被限制，可只 partial 指定字段名。

### docs(schema, mode?)

写入 OpenAPI 的 description / example 等，**不影响运行时**。

**什么时候用：** 对接前端、生成文档时要可读字段说明。

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ description: '用户昵称', example: 'Ada' });
rule.string().docs({ title: 'Name' }, 'replace');
```

docs() 只影响 OpenAPI 元数据，**不会改变**运行时校验行为。

| 参数 | 什么时候用 |
| --- | --- |
| `mode: 'merge'`（默认） | 在已有 docs 上追加 |
| `mode: 'replace'` | 整份覆盖 |

### Validator.has(source, Type)

静态方法：探测验证器或字段表里是否**嵌套包含**某验证器类。

**什么时候用：** 写插件、代码生成时偶尔用；业务 action 里几乎不需要。

```typescript
import { Validator, rule, StringValidator } from '@aomex/common';

Validator.has(rule.string(), StringValidator);
Validator.has({ nest: { name: rule.string() } }, StringValidator);
```

## 下一步

- [schema](./schema)（partial / pick / extend）
- [验证器列表](./builtins)（按任务找 rule.xxx()）
- [查询参数](/zh/web/query) / [请求实体](/zh/web/body)（链式规则挂到路由上）