---
outline: deep
---

# rule.ip()

白名單裡的客戶端地址、VPN 對端、解析器地址，要的是 IP **字面量**，不是主機名。`rule.ip()` 在工廠裡選版本：`'v4'`、`'v6'`，或同時允許兩種。過關後型別是 `string`。本規則不解析 `example.com` 這種名字。

格式不對或版本對不上時，掛到 [請求實體](/zh-TW/web/body) 後通常 **422**。可選 / 預設值見 [通用鏈式](../chain)。CIDR 網段判斷放到 action，用專門的庫。

把這段貼進 `src/schemas/allowlist.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const allowlistBody = schema({
  peer: rule.ip('v4'),
});
```

- `{ peer: '203.0.113.10' }` → 通過
- `{ peer: '2001:db8::1' }`（你限定了 v4）或 `'example.com'` → 422

## 工廠引數：版本

版本只在工廠裡選，沒有 `.v6()` 這種鏈式方法。

```typescript
import { rule } from '@aomex/common';

rule.ip('v4');
rule.ip('v6');
rule.ip(['v4', 'v6']);
```

同時允許兩種時，v4 和 v6 字面量都能過。

## match(pattern: RegExp)

IP 已經合法之後，再疊一層正則。只放行某一段明顯的內網字首（例如以 `10.` 開頭）時可以用；完整 CIDR 請放到 action。

```typescript
import { rule } from '@aomex/common';

rule.ip('v4').match(/^10\./);
```

- `'10.0.0.1'` → 通過
- `'203.0.113.1'` → IP 合法，但 match 失敗 → 422

相近：[string](./string)、[url](./url)。
