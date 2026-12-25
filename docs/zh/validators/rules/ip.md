---
outline: deep
---

# rule.ip()

白名单里的客户端地址、VPN 对端、解析器地址，要的是 IP **字面量**，不是主机名。`rule.ip()` 在工厂里选版本：`'v4'`、`'v6'`，或同时允许两种。过关后类型是 `string`。本规则不解析 `example.com` 这种名字。

格式不对或版本对不上时，挂到 [请求实体](/zh/web/body) 后通常 **422**。可选 / 默认值见 [通用链式](../chain)。CIDR 网段判断放到 action，用专门的库。

把这段贴进 `src/schemas/allowlist.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const allowlistBody = schema({
  peer: rule.ip('v4'),
});
```

- `{ peer: '203.0.113.10' }` → 通过
- `{ peer: '2001:db8::1' }`（你限定了 v4）或 `'example.com'` → 422

## 工厂参数：版本

版本只在工厂里选，没有 `.v6()` 这种链式方法。

```typescript
import { rule } from '@aomex/common';

rule.ip('v4');
rule.ip('v6');
rule.ip(['v4', 'v6']);
```

同时允许两种时，v4 和 v6 字面量都能过。

## match(pattern: RegExp)

IP 已经合法之后，再叠一层正则。只放行某一段明显的内网前缀（例如以 `10.` 开头）时可以用；完整 CIDR 请放到 action。

```typescript
import { rule } from '@aomex/common';

rule.ip('v4').match(/^10\./);
```

- `'10.0.0.1'` → 通过
- `'203.0.113.1'` → IP 合法，但 match 失败 → 422

相近：[string](./string)、[url](./url)。
