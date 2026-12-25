---
outline: deep
---

# 環境変数

`createEnvReader` で Env 表（多くは `process.env`）を束ねる。読むときキーが補完され、必須が欠けていればすぐ例外——あちこちに散らばった `process.env.XXX!` より追いやすい。`@aomex/common` から import するだけで、追加パッケージは不要。

スキャフォールドは環境の読み取りを `src/configs/shared.ts`（と各環境ファイル）に置きます。下は同じ API で 3 通りの読み方を示します：

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

読み方は三つ：

| 書き方                    | 欠けているとき     |
| ------------------------- | ------------------ |
| `env(name)`               | 例外（必須）       |
| `env(name, defaultValue)` | デフォルト値を返す |
| `env.optional(name)`      | `undefined` を返す |

値は**そのまま返す**。文字列の分解や `Number()` はしない。空文字 `''` は欠落とみなさない。渡した `source` の自前プロパティだけを読み、別の `process.env` へフォールバックしない。

## キーに型を付ける

`process.env` の型は `string | undefined`。`PORT` を `number`、任意フラグを `boolean` として扱いたいときは、`createEnvReader` に Env 表を渡す：

```typescript
type Env = {
  DATABASE_URL: string;
  PORT: number;
  FLAG?: boolean;
  API_TOKEN?: string;
};

const env = createEnvReader<Env>(process.env);

env('DATABASE_URL'); // string。欠けると例外
env('PORT', 3000); // number
env.optional('FLAG'); // boolean | undefined
env.optional('API_TOKEN'); // string | undefined
```

使えるキーは表に書いたものだけ。デフォルト値の型も表に合わせる——`env('PORT', '3000')` は型エラー。実行時は依然 `source` の実値を返す。表は**読み方**を縛るだけで、環境変数の文字列を number に変換はしない。

テストやローカルの仮データなら、普通のオブジェクトを束ねてもよい：

```typescript
const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
```

## 次のステップ

- [ログ](/ja/core/logger)（DSN や Webhook などの秘密はよく env から読む）
- [クイックスタート](/ja/starting/installation)（スキャフォールド生成プロジェクトの起動）
