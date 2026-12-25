---
outline: deep
---

# 输入参数

终端里你会写 `--out ./a.csv`、`-d 2024-01-01` 这种开关。`options()` 负责把它们收成 **`ctx.options`**，规则和 Web 的 query / body 用的是同一套 [验证器](/zh/validators/)。校验通过后，`ctx.options.limit` 已经是 number，不必再自己 `Number(...)`。校验失败时，这条指令不会进入 `action`，进程以非零退出码结束。

命令行几乎只能传扁平的字符串。复杂结构优先拆成多个扁平字段，塞进一个字符串再手动 `JSON.parse` 时，类型和失败提示都会丢。

先确认能跑 [Console 应用入口](/zh/console/) 的 `pnpm aomex …`，并且会按 [指令路由](/zh/console/commander) 在 `src/commanders/` 里 `create` 一条指令。`optional()`、`default()`、`min()` 的通用写法见 [通用链式](/zh/validators/chain)。本页只讲它们在命令行上怎么用。做完后，成功导出时终端会看到开始日志；故意漏传或传错时，能对上校验失败的提示和退出码 `1`。

## 给 export 挂上 options()

在 `src/commanders/` 下新建 `export.cmd.ts`（若目录还不存在，先建目录）。把下面整段贴进去。确认 `src/cli.ts` 的 `mount` 里已有 `commanders('./src/commanders')`。

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  docs: { summary: '导出 CSV' },
  mount: [
    options( // [!code focus:13]
      {
        out: rule.string().docs({ description: '输出路径' }),
        date: rule.date('yyyy-MM-dd').optional(),
        limit: rule.int().min(1).default(100),
        verbose: rule.boolean().default(false),
      },
      {
        out: ['o'],
        date: ['d'],
        verbose: ['v'],
      },
    ),
  ],
  action: async (ctx) => {
    const { out, date, limit, verbose } = ctx.options;
    if (verbose) {
      logger.info(`export start out=${out} date=${date} limit=${limit}`);
    }
    logger.info(`would write ${limit} rows to ${out}`);
  },
});
```

`options()` 记住两个参数：

1. **字段表**：键名就是命令行上的长选项名。`out` 对应 `--out`，`limit` 对应 `--limit`。
2. **别名表（可选）**：`out: ['o']` 表示 `-o` 和 `--out` 写入同一个字段。别名在校验之前展开，长短选项不会变成两个字段。

挂上之后，`ctx.options` 的形状与字段表一致：

- `out` 是必填 string。命令行没给 `--out` 时校验失败。
- `limit` 有 `default(100)`，你不传时也是 number `100`，类型上不会缺这一项。
- `verbose` 默认 `false`。命令行写 `--verbose` 或 `-v` 时为 `true`。
- `date` 是可选的。你传了 `2024-01-01` 且格式对，校验通过后是 `Date`；没传则是 `undefined`。

`rule.int().min(1)` 表示 limit 必须是 ≥ 1 的整数。分页、条数这类从 1 起的参数，把 `min(1)` 写在规则上，比进了 `action` 再判断更稳。

字段说明用 `docs({ description: '…' })`，会出现在 `pnpm aomex export --help` 里。规则链本身见 [通用链式](/zh/validators/chain)；日期格式见 [rule.date()](/zh/validators/rules/date)。

不要在 `action` 里自己拆 `process.argv`。那样没有类型，校验失败也不会统一成非零退出。

## 先跑通，再故意传错

在**项目根目录**执行：

```bash
pnpm aomex export --out ./a.csv -d 2024-01-01 --limit 50 -v
pnpm aomex export --help
```

第一条带了 `-v`，成功时终端大概会先出现类似下面的 info 日志（具体排版取决于 Logger 出口），然后进程回到提示符，退出码为 `0`：

```text
export start out=./a.csv date=... limit=50
would write 50 rows to ./a.csv
```

不传 `--limit` 时，`ctx.options.limit` 是 `100`。不传 `-v` 时，`verbose` 为 `false`，上面第一行开始日志不会打。

`pnpm aomex export --help` 会列出 `out` / `date` / `limit` / `verbose`，以及你写的别名 `-o`、`-d`、`-v`，还有 `limit` 的默认值 `100`。

故意漏掉必填的 `--out`：

```bash
pnpm aomex export --limit 50
echo $?
```

这时 **`action` 不会执行**，所以你看不到 `would write …`。`language: 'zh-CN'` 时，终端会出现 error 级日志，文案类似：

```text
out为必填项
```

`echo $?` 打出来是 `1`。CI 里请断言退出码，不要只看有没有打印某行字。

再试一次类型错误：把 limit 写成 `0`（规则要求至少为 1）：

```bash
pnpm aomex export --out ./a.csv --limit 0
```

终端大概会看到类似「limit超出允许的数值范围」的错误，退出码仍是 `1`。把 `--limit` 改成 `50` 或干脆省略（走默认 100），就能重新跑通。

语言码决定这些提示用哪一种语言，见 [Console 应用入口 · language](/zh/console/#language)。

## 布尔开关怎么传

`rule.boolean()` 在命令行上通常这样用：

- 写上 `--verbose` 或 `-v`：得到 `true`
- 不写：若你设了 `default(false)`，得到 `false`
- 需要显式关掉时，可以写 `--no-verbose`（得到 `false`）

把 `verbose` 加进你文件里已有的字段表即可。下面用一条最短的指令确认开关：

```typescript
commander.create('export', {
  mount: [
    options({
      verbose: rule.boolean().default(false), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    logger.info(`verbose=${ctx.options.verbose}`);
  },
});
```

这段超过四行，highlight 标的是默认值那一行。不设 `default(false)` 又不写 `optional()` 时，不传 `--verbose` 会按必填项失败。

## 迁移脚本：方向、步数、只演练

数据库迁移、批处理常常要三个开关：往哪边迁、迁几步、是不是只演练不写入。用 `rule.enum()` 和 `rule.boolean()` 声明在 `options()` 里，手跑和 CI 传同一套 `--dry-run`。校验失败直接非零退出，比在 `action` 里自己解析字符串可靠。

新建 `src/commanders/migrate.cmd.ts`：

```typescript
// src/commanders/migrate.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('migrate', {
  docs: { summary: '执行数据库迁移' },
  mount: [
    options({ // [!code focus:5]
      direction: rule.enum(['up', 'down'] as const).default('up'),
      steps: rule.int().min(1).optional(),
      dryRun: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => {
    const { direction, steps, dryRun } = ctx.options;
    if (dryRun) {
      logger.info(`dry-run direction=${direction} steps=${steps ?? ''}`);
      return;
    }
    logger.info(`migrate direction=${direction} steps=${steps ?? 'all'}`);
  },
});
```

```bash
pnpm aomex migrate --dry-run
pnpm aomex migrate --direction down --steps 1
```

`--dry-run` 时只会打演练日志，不会走到后面的真正迁移。`--direction` 只能是 `up` 或 `down`；写成 `sideways` 时校验失败，退出码 `1`。

真正改库的逻辑请放到 [服务层](/zh/core/service)。上面的 `logger.info('migrate …')` 只是占位，方便你先确认参数已经收进来。

## 和定时任务共用同一套参数

[Cron](/zh/console/cron) 到点执行时，会把 `args` 拼成和你手敲一样的命令行，再走一遍**同一套** `options()`。字段名、类型必须和 `pnpm aomex export --out …` 一致。否则定时能触发，却在校验这一层失败。

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { cron } from '@aomex/cron';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  mount: [
    cron({
      time: '0 2 * * *',
      args: ['--out', '/data/nightly.csv', '--limit', '1000'], // [!code highlight]
    }),
    options({
      out: rule.string(),
      limit: rule.int().min(1).default(100),
    }),
  ],
  action: async (ctx) => {
    logger.info(`export out=${ctx.options.out} limit=${ctx.options.limit}`);
  },
});
```

`cron()` 要生效，还需要在 Console 里挂上调度，见 [定时任务 Cron](/zh/console/cron)。`args` 里的名字必须是 `out`、`limit`，写成 `--output` 会对不上 `options()` 里的 `out`。生产目录 `/data` 要事先存在且进程有写权限。

定时任务的 `args` 与手跑脚本使用同一套选项名。复杂结构拆成扁平字段。本地多用 `--help` 核对字段；失败时看退出码和校验文案。

指令怎么拆文件、加前缀，见 [指令路由](/zh/console/commander)。规则链见 [通用链式](/zh/validators/chain) 和 [验证器快速上手](/zh/validators/)。
