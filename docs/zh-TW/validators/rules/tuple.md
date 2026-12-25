---
outline: deep
---

# rule.tuple()

起止時間對、`[標籤, 下限]`、命令名後面跟可變引數：陣列的**每一位含義可以不同**。`rule.tuple([規則, 規則, ...])` 按位置校驗。沒寫 `rest()` 時，長度必須和你宣告的位數完全一致。過關後型別是元組，例如 `[Date, Date]`。

同質列表（一串 id、一串標籤）用 [array](./array)。長度不對或某一位型別不對時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。

可選 / 預設值見 [通用鏈式](../chain)，它們作用在**整個元組**上，不會讓中間某一位缺席。某一位本身可選，把 `optional()` 寫在那一位的規則上。

元素可以是 `rule.xxx()`、裸欄位表 `{ id: rule.int() }`，或已有 [schema](../schema)。空的 `rule.tuple([])` 只接受 `[]`。

起止時間寫在 `src/schemas/window.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const createWindow = schema({
  name: rule.string(),
  window: rule.tuple([ // [!code focus:4]
    rule.date(),
    rule.date(),
  ]),
});
```

- `{ name: 'sale', window: ['2026-12-25T00:00:00.000Z', '2026-12-26T00:00:00.000Z'] }` → `window` 是 `[Date, Date]`
- 少一位、多一位、或某一位不是日期 → 422

某一位允許預設時：

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string().optional(), rule.int()]);
```

稀疏數組裡第 0 位缺失時，這一位按 optional 處理；第 1 位仍必須是整數。

## rest(validator)

固定字首之後，還允許**零個或多個**尾項，尾項都用同一條規則。再次呼叫 `rest()` 會**替換**上一次的尾項規則。CLI 的 argv（先命令名，後面任意個引數）、前幾位固定、後面一串同型別 flags 時用它。命令規則可以放在 `src/schemas/command.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const commandBody = schema({
  argv: rule.tuple([rule.string()]).rest(rule.string()),
});
```

這時 `argv` 的型別是 `[string, ...string[]]`：至少要有命令名，後面可以再跟任意個字串。

- `['deploy']` 或 `['deploy', '--force', 'prod']` → 通過
- `[]`（缺命令名）或尾項不是字串 → 422

其它寫法：

```typescript
import { rule } from '@aomex/common';

rule.tuple([rule.string(), rule.number()]).rest(rule.boolean());
rule.tuple([rule.string()]).rest({ id: rule.int() });
rule.tuple([]).rest(rule.int());
```

- 第一行：`['a', 1]` 和 `['a', 1, true, false]` 都能過
- 第二行：尾項也可以是物件形狀
- 第三行：空字首，等價於「任意個 int」
