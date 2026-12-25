---
outline: deep
---

# rule.hash()

アップロードコールバックの `contentMd5`、オブジェクトストレージの etag、ファイルの sha256 指紋は、十六進のダイジェストに見えます。`rule.hash(アルゴリズム)` はハッシュを**計算しません**。その文字列を見て、長さがそのアルゴリズムに合うか、許可するのが `0-9` と `a-f`（大文字小文字どちらも可）かだけを見ます。通過後の型は `string` です。

長さが違う、`0x` が付いている、`g` のような非十六進文字がある、といったときは、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。このルールに専用チェーンメソッドはなく、アルゴリズムはファクトリ引数でだけ選びます。任意 / 既定値は [共通チェーン](../chain)。

「任意の hex、アルゴリズム長は問わない」なら [string](./string) に `match` を足します。バイトへ変換するなら [buffer](./buffer) または [uint8array](./uint8array) です。クライアントが Base64 を送っても、このルールは自動ではデコードしません。

この断片を `src/schemas/callback.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const callbackBody = schema({
  contentMd5: rule.hash('md5'),
});
```

- `'d41d8cd98f00b204e9800998ecf8427e'`（32 桁 hex）→ 通過
- 1 桁足りない、1 桁多い、または `g` を含む → 422

## ファクトリ引数：アルゴリズム

アルゴリズムは `rule.hash(...)` の括弧に書きます。名前を間違えたときは型ヒントを基準にしてください。

| アルゴリズム | 十六進の長さ | よくある場面 |
| --- | --- | --- |
| `md5` / `md4` | 32 | 旧システムのチェックサム |
| `sha1` | 40 | Git、古い etag |
| `sha256` | 64 | ファイル指紋、オブジェクトストレージ |
| `sha384` | 96 | より長い SHA-2 |
| `sha512` | 128 | より長い SHA-2 |
| `ripemd128` / `tiger128` | 32 | まれなアルゴリズムの接続 |
| `ripemd160` / `tiger160` | 40 | まれなアルゴリズムの接続 |
| `tiger192` | 48 | まれなアルゴリズムの接続 |
| `crc32` / `crc32b` | 8 | 短いチェック |

オブジェクトストレージの etag では sha256 がよく使われます。

```typescript
import { rule, schema } from '@aomex/common';

export const objectBody = schema({
  etag: rule.hash('sha256'),
});
```

64 桁 hex は通ります。md5 のような 32 桁にすると 422 になります。
