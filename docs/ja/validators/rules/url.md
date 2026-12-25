---
outline: deep
---

# rule.url()

アバターのアドレス、ホームページ、決済コールバック、ドキュメントのリンクは、どれも完全な URL です。`rule.url()` は文字列が URL としてパースでき、プロトコルが許可リストに入っていることを求めます。既定では `http` と `https` だけを受けます。通過後も、渡したアドレス文字列のままで、型は `string` です。

`://` が欠けている、プロトコルがリストにない、そもそも URL ではない、といったときは、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。任意 / 既定値は [共通チェーン](../chain)。

アバターを省略できるとき、この断片を `src/schemas/profile.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const profileBody = schema({
  avatar: rule.url().optional(),
});
```

- `{ avatar: 'https://cdn.example.com/u/1.png' }` → 通過
- `{ avatar: 'not a url' }` または `'ftp://files.example.com/a'`（既定のプロトコルリストに ftp はない）→ 422

このルールの専用メソッドは `scheme()` です。

## scheme(schemes: string[])

許可するプロトコルリストを**上書き**します（既定リストへの追加ではありません）。プロトコル名は大文字小文字を区別しません。呼ばないときの既定は `['http', 'https']` です。

本番のコールバックは HTTPS だけ、社内ミラーでは http と https の両方、まれなプロトコル（ftp など）を明示したいときだけ変えます。

```typescript
import { rule } from '@aomex/common';

rule.url().scheme(['https']);
rule.url().scheme(['https', 'http']);
```

コールバックフィールドの完全な例：

```typescript
import { rule, schema } from '@aomex/common';

export const webhookBody = schema({
  callback: rule.url().scheme(['https']),
});
```

- `'https://hooks.example.com/pay'` → 通過
- `'http://hooks.example.com/pay'` → 422（リストに http がない）

`scheme(['https'])` は既定リストを差し替えます。http も残したいなら、`'http'` も一緒に書きます。

近いもの：[email](./email)、[string](./string)、[ip](./ip)。
