---
outline: deep
---

# rule.hash()

**16 進ハッシュ文字列の形**（アルゴリズムごとの定長）を検証します：contentMd5、etag、sha256 フィンガープリント（ハッシュは計算せず、形式だけを見ます）。

共通チェーンは [共通チェーン](../chain) を参照。以降は**このルール専用**のメソッドだけを書きます。

```typescript
import { rule, schema } from '@aomex/common';

export const callbackSchema = schema({
  contentMd5: rule.hash('md5').required(), // [!code highlight]
});
// 'd41d8cd98f00b204e9800998ecf8427e' → 通过
```

- 通過後の型は string です。
- アルゴリズムはファクトリだけで選びます：md5 / sha1 / sha256 / sha512 など；先頭に `0x` や Base64 だと通常は失敗します。

ファクトリ引数で選びます：`md5`、`sha1`、`sha256`、`sha512` など。アップロードコールバックやオブジェクトストレージの etag では **sha256**（64 桁の 16 進）がよく使われます：

```typescript
import { rule, schema } from '@aomex/common';

export const objectSchema = schema({
  etag: rule.hash('sha256').required(),
});
// 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' → 通过
```

未知のアルゴリズムは型ヒントと実行時エラーに従ってください。

共通チェーンは [共通チェーン](../chain)；近い形は [string](./string)、[buffer](./buffer)、[file](./file)。