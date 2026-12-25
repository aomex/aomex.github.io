---
outline: deep
---

# rule.date()

预约时间、生日、报表起止、埋点时间戳，业务里通常要的是 JavaScript 的 `Date`，而不是一段字符串。`rule.date()` 过关后得到 `Date` 对象。

默认接受：已经是 `Date` 的值、ISO 时间字符串、以及常见时间戳（10 位秒、13 位毫秒、带小数的秒）。解析失败或超出 min / max 时，挂到 [请求实体](/zh/web/body) 后通常 **422**。

`rule.dateTime()` 已不推荐，请改用 `rule.date()`。可选 / 默认值见 [通用链式](../chain)。自定义格式的 token 见 [Luxon 格式表](https://moment.github.io/luxon/#/formatting?id=table-of-tokens)。

不能约过去的预约，写在 `src/schemas/booking.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const bookingBody = schema({
  at: rule.date().min(() => { // [!code highlight]
    return new Date();
  }),
});
```

- `{ at: '2027-06-01T10:00:00.000Z' }` 或毫秒时间戳 → `Date`
- `{ at: 'not-a-date' }` 或早于「现在」→ 422

## 自定义解析格式

不传格式时，字符串按 ISO 解析。客户端传来 `2026/12/25` 这类固定写法时，把 Luxon 格式串传给工厂。可以同时给多种格式，从左到右依次尝试。标准 ISO 或时间戳不必传格式。例如 `src/schemas/report-query.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const reportQuery = schema({
  day: rule.date('yyyy/MM/dd', 'yyyy-MM-dd'),
});
```

- `'2026/12/25'` 或 `'2026-12-25'` → `Date`
- `'25-12-2026'` → 422

只存「哪一天」、不关心时刻时，业务和数据库类型要对齐，不要全靠默认 ISO 解析隐含时区。

## min(freshDate: () => Date, inclusive?: boolean)

限制最早时间。必须传入**函数**，每次校验时再取边界。第二个参数默认 `true`（包含该时刻）。不能约过去、生效日不早于今天时用它。

```typescript
import { rule } from '@aomex/common';

rule.date().min(() => {
  return new Date();
});
```

请写成 `min(() => { return new Date(); })`。不要写成 `min(new Date())`：边界会停在进程启动那一刻。未来的预约时间通过；早于「现在」→ 422。

## max(freshDate: () => Date, inclusive?: boolean)

限制最晚时间。同样传入函数。第二个参数默认 `true`。不能选未来、活动结束一年内时用它。

```typescript
import { rule } from '@aomex/common';

rule.date().max(() => { // [!code focus:9]
  return new Date();
});

rule.date().max(() => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d;
});
```

上限之内通过；晚于上限 → 422。

## parseFromTimestamp(is?: boolean)

是否把时间戳解析成 `Date`。**默认已开启。** 支持 13 位毫秒、14 位带毫秒的秒、10 位秒；数字或纯数字字符串都可以。移动端只传毫秒时间戳时保持默认即可。契约只要 ISO 字符串时，关掉解析。

```typescript
import { rule } from '@aomex/common';

rule.date();
rule.date().parseFromTimestamp(false);
```

默认：`1711257956199` → `Date`。关掉之后，同样的时间戳会失败。

纯数字时间戳字段也可以用 [int](./int)；只要字符串、不转 `Date` 时用 [string](./string)。
