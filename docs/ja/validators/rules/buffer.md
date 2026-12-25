---
outline: deep
---

# rule.buffer()

署名バイト、暗号文、キュージョブの生データは、Node.js ではよく `Buffer` です。`rule.buffer()` が通ると `Buffer` が得られます。既定では本物の `Buffer` だけを受けます。ブラウザや普通の JSON body は Buffer を送れないので、対外 API ではほぼ `parseFrom()` と組み合わせ、先に hex / base64 文字列を受けます。

Buffer でもなく、エンコードも解けないときは、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。汎用の `Uint8Array` だけでよく、Node の Buffer に限定しないときは [uint8array](./uint8array)。「hex に見えるか」だけ見てバイトへ変換しないときは、[hash](./hash) または [string](./string)。任意 / 既定値は [共通チェーン](../chain)。

この断片を `src/schemas/attestation.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const attestationBody = schema({
  signature: rule.buffer().parseFrom('base64'),
});
```

- `{ signature: 'SGVsbG8=' }` → `Buffer`（中身は `Hello`）
- `parseFrom` を開いていないとき、同じ文字列 → 422
- `{ signature: '!!!' }` → 422

## parseFrom(...encodings)

文字列から `Buffer` へ戻そうとします。`'hex'`、`'base64'` を書け、両方書いて列挙した順に試すこともできます。REST JSON で十六進の署名や base64 の画像バイトを送るときに使います。hex は `0x` プレフィックスを付けてもよく、十六進の長さは偶数である必要があります。

```typescript
import { rule } from '@aomex/common';

rule.buffer().parseFrom('base64');
rule.buffer().parseFrom('hex', 'base64');
```

- `parseFrom('hex')` のとき `'48656c6c6f'` または `'0x48656c6c6f'` → `Buffer`
- 奇数長の hex（たとえば `'abc'`）→ 422
- すでに `Buffer` の値は、文字列デコードを経ずにそのまま通る

近いもの：[uint8array](./uint8array)、[file](./file)、[hash](./hash)、[string](./string)。
