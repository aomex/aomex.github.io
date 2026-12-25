---
outline: deep
---

# rule.ip()

許可リストのクライアントアドレス、VPN の対向、リゾルバのアドレスが欲しいのは IP の**リテラル**であり、ホスト名ではありません。`rule.ip()` はファクトリでバージョンを選びます。`'v4'`、`'v6'`、または両方です。通過後の型は `string` です。このルールは `example.com` のような名前を解決しません。

形式が違う、またはバージョンが合わないと、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。任意 / 既定値は [共通チェーン](../chain)。CIDR の網判定は action に置き、専用ライブラリを使います。

この断片を `src/schemas/allowlist.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const allowlistBody = schema({
  peer: rule.ip('v4'),
});
```

- `{ peer: '203.0.113.10' }` → 通過
- `{ peer: '2001:db8::1' }`（v4 に限定したとき）または `'example.com'` → 422

## ファクトリ引数：バージョン

バージョンはファクトリでだけ選びます。`.v6()` のようなチェーンメソッドはありません。

```typescript
import { rule } from '@aomex/common';

rule.ip('v4');
rule.ip('v6');
rule.ip(['v4', 'v6']);
```

両方を許すときは、v4 と v6 のリテラルがどちらも通ります。

## match(pattern: RegExp)

IP がすでに合法なあと、正規表現をもう一層かけます。分かりやすい社内プレフィックス（たとえば `10.` 始まり）だけ通すときに使えます。完全な CIDR は action に置いてください。

```typescript
import { rule } from '@aomex/common';

rule.ip('v4').match(/^10\./);
```

- `'10.0.0.1'` → 通過
- `'203.0.113.1'` → IP としては合法だが match が失敗 → 422

近いもの：[string](./string)、[url](./url)。
