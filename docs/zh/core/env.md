---
outline: deep
---

# 环境变量

用 `createEnvReader` 绑一份 Env 表（常见是 `process.env`），读的时候键名可补全，缺必填项会直接抛错——比到处写 `process.env.XXX!` 好查。从 `@aomex/common` 引入，不用另装包。

脚手架把环境读取放在 `src/configs/shared.ts`（以及各环境文件）。下面用同一套 API 演示三种读法：

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

三种读法：

| 写法                      | 缺失时           |
| ------------------------- | ---------------- |
| `env(name)`               | 抛错（必填）     |
| `env(name, defaultValue)` | 返回默认值       |
| `env.optional(name)`      | 返回 `undefined` |

取值**原样返回**，不做字符串拆解或 `Number()`；空字符串 `''` 不算缺失。只读传入的 `source` 自有属性，不会回落到别处的 `process.env`。

## 给键补类型

`process.env` 在类型上是 `string | undefined`。想把 `PORT` 收成 `number`、把可选开关收成 `boolean`，给 `createEnvReader` 传一个 Env 表：

```typescript
type Env = {
  DATABASE_URL: string;
  PORT: number;
  FLAG?: boolean;
  API_TOKEN?: string;
};

const env = createEnvReader<Env>(process.env);

env('DATABASE_URL'); // string，缺失抛错
env('PORT', 3000); // number
env.optional('FLAG'); // boolean | undefined
env.optional('API_TOKEN'); // string | undefined
```

这时键名只能是表里声明过的；默认值类型也要跟表一致——`env('PORT', '3000')` 会类型报错。运行时仍按 `source` 里的实际值返回；表只约束**怎么读**，不会帮你把环境变量字符串转成 number。

测代码或本地假数据时，也可以直接绑普通对象：

```typescript
const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
```

## 下一步

- [日志](/zh/core/logger)（DSN、Webhook 等密钥常从 env 读）
- [快速安装](/zh/starting/installation)（脚手架生成的项目怎么起）
