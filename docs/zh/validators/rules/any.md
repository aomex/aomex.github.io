---
outline: deep
---

# rule.any()

插件 `settings`、审计日志的 before / after、迁移期还说不清的字段：形状暂时定不下来，但值必须出现。`rule.any()` **几乎不约束形状**，只要值算「有」，就原样收下。

过关后类型很宽（常见 JSON 形态的联合，以编辑器推断为准）。OpenAPI 里也会比较含糊。消费结果时，你往往还要自己再收窄，或换成更具体的规则。没有专属链式方法；可选 / 默认值见 [通用链式](../chain)。

键名随意、但每个值类型相同，用 [record](./record)。多种已知形状用 [oneOf](./one-of)。对外 API 长期使用 `rule.any()`，前端和文档都看不到真实形状。联调结束后请换成 [object](./object) 或 [record](./record)。

把这段贴进 `src/schemas/plugin.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const pluginBody = schema({
  name: rule.string(),
  settings: rule.any().optional(), // [!code highlight]
});
```

`{ name: 'ocr', settings: { limit: 10 } }` 和 `{ name: 'ocr', settings: ['a', 'b'] }` 都能通过；`name` 缺失时挂到 [请求实体](/zh/web/body) 后通常 **422**。`settings` 本身几乎不会因为形状失败。挂到路由后，`name` 是 string，`settings` 仍要你自己收窄，或换成具体规则。
