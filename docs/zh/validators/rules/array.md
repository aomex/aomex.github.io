---
outline: deep
---

# rule.array()

标签列表、一批 ID、订单行，都是**同质数组**：每一项用同一条规则。`rule.array(元素规则)` 过关后得到数组，元素类型跟元素规则走。写对象形状时，等价于 `rule.array(rule.object({ ... }))`。

不传元素规则的 `rule.array()` 得到 `unknown[]`，一般只在你稍后自己收窄时使用。每一位含义不同、长度也固定的数组，用 [tuple](./tuple)。可选 / 默认值见 [通用链式](../chain)。元素不合法、长度不对、或要求唯一却出现重复时，挂到 [请求实体](/zh/web/body) 后通常 **422**。

把这段贴进 `src/schemas/batch.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const batchBody = schema({
  ids: rule.array(rule.int()).length({ min: 1, max: 100 }), // [!code highlight]
  tags: rule.array(rule.string()).length({ min: 1, max: 20 }),
});
```

- `{ ids: [1, 2], tags: ['a'] }` → `ids` 是 `number[]`，`tags` 是 `string[]`
- `{ ids: [] }`、超过 100 个、或某个 id 不是整数 → 422

query 里「一个值和多个值形态不一样」，见下面的 `forceToArray`。

## length(n | { min?, max? })

限制数组长度。`length(2)` 表示必须正好 2 项；`length({ min: 1, max: 20 })` 限制最少 / 最多。至少一个标签、一次最多提交 100 条时用它。两位含义相同（两个数字坐标）也可以 `length(2)`；含义不同用 [tuple](./tuple)。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).length({ min: 1, max: 20 });
rule.array(rule.number()).length(2);
```

长度不在范围内 → 422。

## unique()

按**整项**去重。比较方式和 `Set` / `Map` 的键相同：`NaN` 与 `NaN` 算相同，`+0` 与 `-0` 算相同。对象按引用判断：两个内容一样、但是不同对象，不算重复。字符串标签、数字 id 不能重复时用它。OpenAPI 会带上 `uniqueItems: true`。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique();
```

`['a', 'a']` → 422。`['a', 'b']` 通过。

## unique(key)

当元素是对象时，按对象上的某个**固定键**去重。不支持 `'a.b'` 这种路径。这种写法**不会**写入 OpenAPI 的 `uniqueItems`。订单行按 `sku` 去重、成员按 `userId` 去重时用它。

```typescript
import { rule } from '@aomex/common';

rule.array({ sku: rule.string(), qty: rule.int() }).unique('sku');
```

两行 `sku` 相同 → 422。

## unique(fn)

先对每一项抽出一个指纹，再按指纹去重。指纹比较同样是 `Set` 语义。也不会写入 OpenAPI 的 `uniqueItems`。标签大小写不敏感、按归一化后的字段去重时用它。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).unique((s) => {
  return s.toLowerCase();
});
```

`['Ada', 'ada']` → 422。

## forceToArray('separator', separator?)

把**字符串**按分隔符拆成数组。默认分隔符是逗号（两侧空白可有可无）。query 写成 `?tags=a,b,c` 或 `?ids=1,2,3`，进来是一整段字符串时用它。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('separator');
rule.array(rule.int()).forceToArray('separator', '|');
```

`'a,b,c'` → `['a', 'b', 'c']`。已经是数组时仍按数组校验。

## forceToArray('block')

把非数组输入当成**只有一项**的数组。单选 `?tag=news` 进来是字符串 `'news'`，多选 `?tag=news&tag=dev` 才是数组。不处理的话，单值和多值形态不一致，容易 422。

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string()).forceToArray('block');
```

`'news'` → `['news']`。已经是 `['news']` 时保持数组。JSON body 里已经是数组时，一般不需要 `forceToArray`。
