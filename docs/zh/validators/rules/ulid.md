---
outline: deep
---

# rule.ulid()

订单号、同步游标 `after`，有的系统不用 UUID，而用 [ULID](https://github.com/ulid/spec)：固定 26 个字符，大致按时间有序。`rule.ulid()` 检查字符串形态——第一位是 `0`～`7`，其余用 Crockford 字母表，并且必须大写。过关后类型是 `string`。

本规则没有版本参数，也没有专属链式方法。可选 / 默认值见 [通用链式](../chain)。UUID 用 [uuid](./uuid)。

订单详情的路径参数见 [路径参数](/zh/web/params)。把规则写进 `src/schemas/order-params.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const orderParams = schema({
  orderId: rule.ulid(),
});
```

- `/orders/01ARZ3NDEKTSV4RRFFQ69G5FAV` → 通过，挂到路由后类型是 string
- 长度不对、含小写、或含 `I` / `L` / `O` / `U` → 通常 **422**

客户端若传来小写 ULID，本规则会失败。需要兼容时，在业务入口统一转成大写，或改用更宽的 [string](./string)（不推荐当对外 id）。形态错用 422；订单不存在再用 404。
