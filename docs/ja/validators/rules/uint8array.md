---
outline: deep
---

# rule.uint8array()

汎用ランタイムの生バイト、署名、暗号文は、Node の `Buffer` に縛られない `Uint8Array` のほうがよくあります。`rule.uint8array()` が通ると `Uint8Array` が得られます。`Buffer` は `Uint8Array` のサブクラスなので、こちらも受けます。

既定では本物の `Uint8Array`（Buffer を含む）だけを受けます。JSON body はバイナリを送れないので、対外 API ではほぼ `parseFrom()` と組み合わせ、先に hex / base64 文字列を受けます。エンコードが解けないと、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。

Node.js の `Buffer` だけでよく、普通の `Uint8Array` は要らないときは [buffer](./buffer)。hex の形だけ見てバイトへ変換しないときは、[hash](./hash) または [string](./string)。任意 / 既定値は [共通チェーン](../chain)。

この断片を `src/schemas/attestation.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.uint8array().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Uint8Array`
- `parseFrom` を開いていないとき、同じ文字列 → 422

## parseFrom(...encodings)

文字列から `Uint8Array` へ戻そうとします。`'hex'`、`'base64'` を書け、両方書くこともできます。REST JSON で十六進の署名や base64 の画像バイトを送るときに使います。hex は `0x` プレフィックスを付けてもよく、長さは偶数である必要があります。

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64');
rule.uint8array().parseFrom('hex', 'base64');
```

- `'48656c6c6f'` を `parseFrom('hex')` で受ける → `Uint8Array`
- 奇数長の hex → 422
- すでに `Uint8Array` または `Buffer` の値はそのまま通る

近いもの：[buffer](./buffer)、[file](./file)、[hash](./hash)、[string](./string)。
