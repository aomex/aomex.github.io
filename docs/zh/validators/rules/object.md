---
outline: deep
---

# rule.object()

body 里的 `profile`、嵌套配置、把已有 [schema](../schema) 嵌进更大的形状，都是具名 JSON 对象。`rule.object({ 字段表 })` 按你声明的键校验。过关后得到对象。

默认是白名单：你没声明的字段会被丢掉，请求仍然算成功。客户端多传的字段默认会静默消失。业务必须看到多出来的键时，用下面的 `additional()`。字段形状不对时，挂到 [请求实体](/zh/web/body) 后通常 **422**。

键名不固定、值类型统一时，优先 [record](./record)。可选 / 默认值见 [通用链式](../chain)。

嵌套也可以写成裸对象 `{ bio: rule.string().optional() }`，效果和再包一层 `rule.object(...)` 相同。也可以传入已有 schema：`rule.object(userSchema)`。

把这段贴进 `src/schemas/user.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const userBody = schema({
  id: rule.int(),
  profile: rule.object({ // [!code highlight]
    bio: rule.string().optional(),
  }),
});
```

- `{ id: 1, profile: { bio: 'hi' } }` → 通过，`profile` 的类型是 `{ bio?: string }`
- `{ id: 1, profile: { bio: 'hi', extra: true } }` → 仍通过，但 `extra` 会被丢掉
- `{ id: 1, profile: 'hi' }` → 422（非严格模式下，合法 JSON 对象字符串会先被 parse，见 `parseFromString`）

不传字段表的 `rule.object()` 只要求「是个对象」，键原样留下，类型很宽。日常嵌套请写出字段表。

## additional()

保留对象里**所有**未在字段表声明的键，值原样留下。Webhook 原样透传、代理场景多出来的键也要入库时用它。能白名单就仍尽量白名单。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional();
```

`{ id: 1, traceId: 'x' }` 两个键都在。过关后类型会变宽，多出来的键是 `unknown`。

## additional({ key?, value? })

按规则保留额外键。可以只限制键名、只限制值类型，或两者同时满足才留下。只保留 `meta_` / `ext_` 前缀、额外值必须是 string 时用它。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).additional({ key: /^(meta|ext)_/ });
rule.object().additional({ value: rule.string() });
rule.object({ id: rule.int() }).additional({ value: rule.number() });
```

- `additional({ key: /^(meta|ext)_/ })`：`meta_source` 留下，`foo` 丢掉
- 额外键的值过不了 `value` 规则时，这个键不会出现在结果里（不会因此让整次校验失败）
- 没有固定字段、每个值都同一规则时，用 [rule.record()](./record) 更直接

## parseFromString(is?: boolean)

尝试用 `JSON.parse` 把字符串转成对象。非严格模式下，这一步**默认是开着的**。表单或 query 把 JSON 塞进单个字符串（例如 `filter={"status":"on"}`）时用它。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).parseFromString();
```

`'{"id":1}'` → `{ id: 1 }`。JSON 坏了或 parse 出来不是对象 → 422。传 `parseFromString(false)` 可以关掉。

## strict(is?: boolean)

打开后，**不会**自动从字符串 parse 出对象，除非你再调用 `parseFromString(true)`。JSON body 已经是对象、你不希望一段普通字符串被误当成 JSON 时用它。

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

真正的 `{ id: 1 }` 通过；字符串 `'{"id":1}'` → 422。
