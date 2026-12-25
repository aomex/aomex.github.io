---
outline: deep
---

# 環境変数

**環境変数**は、OS が Node プロセスに渡す「名前 → 文字列」の表です。データベースのアドレス、ポート、第三者の鍵はソースに書かず、起動前に環境へ置き、プログラムが読み出します。Node ではこの表が `process.env` です。ローカル開発ではキーと値をプロジェクト根の `.env` に書き、起動スクリプトが読み込みます（スキャフォールドの `aomex` スクリプトは `--env-file-if-exists=.env` を付けています）。

`createEnvReader` は Env 表（多くは `process.env`）を束ねます。読むときキー名が補完され、必須が欠けていればすぐ例外になるので、あちこちの `process.env.XXX!` より追いやすいです。`@aomex/common` から import するだけで、追加のパッケージは不要です。プロジェクトをすでに [クイックインストール](/ja/starting/installation) で立ち上げているなら、スキャフォールドはたいてい `src/configs/` を書いてあります。DSN や Webhook などの秘密もよくここから読みます。詳しくは [ログ](/ja/core/logger)。

## まず動く読み取りを書く

スキャフォールドは環境の読み取りを `src/configs/shared.ts`（と各環境ファイル）に置きます。なければこのファイルを**新規作成**します。三通りの読み方を先に全部使います：

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

| 書き方 | 欠けているとき | いつ使うか |
| --- | --- | --- |
| `env(name)` | 例外（必須） | これがないとプロセスを起こすべきではないとき。例：データベース URL |
| `env(name, defaultValue)` | デフォルト値を返す | ローカルでは省略できるとき。例：ポート |
| `env.optional(name)` | `undefined` を返す | 機能スイッチ、あってもなくてもよい Token |

値はそのまま返し、文字列の分解や `Number()` はしません。`process.env` の値はすべて文字列なので、この時点の `port` の型はまだ `string` です。数字にするなら自分で変換します：

```typescript
export const httpPort = Number(env('PORT', '3000'));
```

空文字 `''` は**欠落とみなしません**：`PORT=` のとき `env('PORT', '3000')` は `''` になり、`'3000'` には落ちません。渡した `source` の自前プロパティだけを読み、別の `process.env` へフォールバックしません。

## .env を足して起動する

プロジェクト根に `.env` を**新規作成**します（git には入れない）：

```bash
DATABASE_URL=mysql://root:pass@127.0.0.1:3306/app
PORT=3000
```

`package.json` の起動コマンドが `.env` を読むことを確認します（スキャフォールドはすでに付いています）。それから：

```bash
pnpm start
```

`DATABASE_URL` が無く、コードが `env('DATABASE_URL')` を走らせていると、設定を読む段階でプロセスが例外を投げます。文言は「缺少环境变量：DATABASE_URL」に近い形です。空のアドレスで DB に繋ぎに行くより早く失敗します。

ローカルで `PORT` を書かなくてよいなら、デフォルト値つきの読み方を使います。本番デプロイではオーケストレータから明示的に注入し、「たまたま手元にある」には頼らないでください。

## キーに型を付ける

`process.env` の型は `string | undefined` です。キー名を一枚の表に制限したいときは、`createEnvReader` に Env 表を渡します：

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

env('DATABASE_URL'); // string。欠けると例外
env('PORT', 3000); // number
env.optional('FLAG'); // boolean | undefined
env.optional('API_TOKEN'); // string | undefined
```

使えるキーは表に書いたものだけです。デフォルト値の型も表に合わせます——`env('PORT', '3000')` は型エラーになります。実行時は `source` の実値を返します。表は読み方を縛るだけで、環境変数の文字列を number にはしません。本当に `process.env` から数字を読むなら、やはり `Number(...)` するか、テストでは下のような普通のオブジェクトを束ねます。

スキャフォールドの書き方は、表の `PORT` を `string` のままにし、読んだあとに `Number(...)` します：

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

秘密は各環境ファイルで読みます。たとえば開発環境ではデータベースアドレスが必須です：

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

[キャッシュ](/ja/core/cache) の Redis の host とパスワード、[Kafka](/ja/core/kafka) のアカウントも、同じように env から読みます。

## テストでは普通のオブジェクトを束ねる

コードを試すときやローカルの仮データでは、本物の `process.env` を書き換えず、普通のオブジェクトを直接束ねます。このとき値は number / boolean でもよく、渡したオブジェクトと一致します：

```typescript
import { createEnvReader } from '@aomex/common';

const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
env('NAME'); // 'aomex'
env.optional('MISSING'); // undefined
```

`env('MISSING')` は例外を投げます。必須欠落を試すときは、投げられることを断言すれば足ります。
