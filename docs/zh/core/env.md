---
outline: deep
---

# 环境变量

**环境变量**是操作系统交给 Node 进程的一组「名字 → 字符串」。数据库地址、端口、第三方密钥不要写进源码，启动前放进环境里，程序再读出来。Node 里这份表就是 `process.env`。本机开发常把键值写在项目根目录的 `.env` 文件中，启动脚本再加载进去（脚手架的 `aomex` 脚本会带 `--env-file-if-exists=.env`）。

`createEnvReader` 绑一份 Env 表（常见是 `process.env`）：读的时候键名可补全，缺必填项会直接抛错，比到处写 `process.env.XXX!` 好查。从 `@aomex/common` 引入，不用另装包。项目已经用 [快速安装](/zh/starting/installation) 拉起来的话，脚手架通常已经写好 `src/configs/`。DSN、Webhook 等密钥通常也从这里读，见 [日志](/zh/core/logger)。

## 先写一份能跑的读取

脚手架把环境读取放在 `src/configs/shared.ts`（以及各环境文件）。没有的话，**新建**这个文件。三种读法先都用上：

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

| 写法 | 缺失时 | 什么时候用 |
| --- | --- | --- |
| `env(name)` | 抛错（必填） | 没有它进程就不该起来，例如数据库 URL |
| `env(name, defaultValue)` | 返回默认值 | 本地可以省略，例如端口 |
| `env.optional(name)` | 返回 `undefined` | 功能开关、可有可无的 Token |

取值原样返回，不做字符串拆解或 `Number()`。`process.env` 里的值都是字符串，所以这时 `port` 的类型仍是 `string`。要变成数字，自己转：

```typescript
export const httpPort = Number(env('PORT', '3000'));
```

空字符串 `''` **不算缺失**：`env('PORT', '3000')` 在 `PORT=` 时得到 `''`，不会落到 `'3000'`。只读传入的 `source` 自有属性，不会回落到别处的 `process.env`。

## 配上 .env 再启动

在项目根目录**新建** `.env`（不要提交到 git）：

```bash
DATABASE_URL=mysql://root:pass@127.0.0.1:3306/app
PORT=3000
```

确认 `package.json` 里启动命令会加载 `.env`（脚手架已带）。然后：

```bash
pnpm start
```

缺 `DATABASE_URL` 且代码走了 `env('DATABASE_URL')` 时，进程会在读配置阶段抛错，文案类似「缺少环境变量：DATABASE_URL」。这比带着空地址去连库更早失败。

若你希望本地可以不写 `PORT`，用带默认值的读法；生产部署则在编排系统里显式注入，不要依赖「碰巧本机有」。

## 给键补类型

`process.env` 在类型上是 `string | undefined`。想把键名限制在一张表里，给 `createEnvReader` 传一个 Env 表：

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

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

这时键名只能是表里声明过的；默认值类型也要跟表一致——`env('PORT', '3000')` 会类型报错。运行时仍按 `source` 里的实际值返回：表只约束怎么读，不会帮你把环境变量字符串转成 number。真要从 `process.env` 读出数字，仍要 `Number(...)`，或在测试里直接绑下面这种普通对象。

脚手架的写法是：表里 `PORT` 仍标成 `string`，读出来再 `Number(...)`：

```typescript
import process from 'node:process';
import { createEnvReader } from '@aomex/common';

const env = createEnvReader<{
  NODE_ENV?: 'development' | 'production' | 'integration';
  PORT?: string;
}>(process.env);

export const environment = env('NODE_ENV', 'development');
export const http_port = Number(env('PORT', '3000'));
```

密钥放到各环境文件里读。例如开发环境必须有数据库地址：

```typescript
// src/configs/development.ts
import { createEnvReader } from '@aomex/common';

const secrets = createEnvReader<{
  DATABASE_URL: string;
}>(process.env);

export const development = {
  database: secrets('DATABASE_URL'), // [!code highlight]
};
```

[缓存](/zh/core/cache) 里 Redis 的 host、密码，[Kafka](/zh/core/kafka) 里的账号，也按同样方式从 env 读。

## 测试里绑普通对象

测代码或本地假数据时，不必改真正的 `process.env`，直接绑普通对象。这时值可以是 number / boolean，和你传入的对象一致：

```typescript
import { createEnvReader } from '@aomex/common';

const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
env('NAME'); // 'aomex'
env.optional('MISSING'); // undefined
```

`env('MISSING')` 会抛错。测必填缺失时，断言它会抛即可。
