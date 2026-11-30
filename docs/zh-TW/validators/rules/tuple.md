---
outline: deep
---

# rule.tuple()

校驗 **按位置含義不同的陣列**：起止時間對、`[標籤, 下限]`、命令名 + 可變引數——每一位可以是不同規則，長度預設也固定。

同質列表（一串 id、一串標籤）用 [array](./array)。通用鏈見 [通用鏈式](../chain)，下文只寫**本規則專屬**方法。

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([
    // [!code focus:3]
    rule.date(),
    rule.date(),
  ]),
});
// window 推断为 [Date, Date]；少一位或多一位都会失败
```

- 傳入的陣列按**下標**逐個套對應規則；元素可以是 `rule.xxx()`、裸欄位表 `{ id: rule.int() }`、或已有 [schema](../schema)。
- 沒掛 `rest()` 時，長度必須與宣告位數完全一致（空 `rule.tuple([])` 只收 `[]`）。
- 整段可缺省時用 `.optional()` / `.default([...])`——作用在**整個元組**，不會把某一位移成可缺位。
- OpenAPI 寫成 `prefixItems`；無 `rest` 時 `items: false` 且帶 `minItems` / `maxItems`。

### rest(validator)

**什麼時候用：** 前面幾位固定，後面還要零個或多個同規則尾項（CLI argv、可變 flags）。

```typescript
import { rule, schema } from '@aomex/common';

export const commandSchema = schema({
  argv: rule.tuple([rule.string()]).rest(rule.string()), // [!code highlight]
});
// 推断 [string, ...string[]]：至少命令名，后面可跟任意个字符串参数
```

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
// ['a', 1] / ['a', 1, true, false] 都过；缺前缀或尾项类型不对会失败

rule.tuple([rule.string()]).rest({ id: rule.int() });
// 尾项也可以是对象形状
```

再次呼叫 `rest()` 會**替換**上一次的尾項規則，不會疊加兩套。空字首也可以：`rule.tuple([]).rest(rule.int())` 等價「任意個 int」。

某一位本身允許缺省，把 optional 寫在**該位規則**上，例如 `rule.tuple([rule.string().optional(), rule.int()])`——稀疏陣列裡缺第 0 位時仍可過。

通用鏈見 [通用鏈式](../chain)；[array](./array)、[object](./object)、[schema](../schema)。
