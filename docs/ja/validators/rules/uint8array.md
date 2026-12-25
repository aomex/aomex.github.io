---
outline: deep
---

# rule.uint8array()

**Uint8Array** のバイトを検証する：ブラウザ / 汎用ランタイムの生バイト、署名、暗号文。Buffer は Uint8Array のサブクラスなので、こちらも受け付ける。

共通チェーンは [共通チェーン](../chain) を参照。以降は**このルール専用**のメソッドのみ記す。

```typescript
import { rule, schema } from '@aomex/common';

export const attestationSchema = schema({
  signature: rule.uint8array().parseFrom('base64').required(), // [!code highlight]
});
// 'SGVsbG8=' → Uint8Array
```

- デフォルトは本物の Uint8Array（Buffer を含む）のみ。parseFrom 未設定時は JSON 文字列は自動変換されない。
- parseFrom('hex', 'base64') 後もフィールド推論は Uint8Array。
- Node.js Buffer だけが欲しく、普通の Uint8Array は不要なら [rule.buffer()](./buffer)。
- ブラウザの JSON body にバイナリは載せられない——外向けはほぼ文字列 + parseFrom。

### parseFrom(...encodings: 'hex' | 'base64')

**いつ使うか：** REST JSON で hex 署名、base64 の画像バイト。複数並べると実装が順に試す。

```typescript
import { rule } from '@aomex/common';

rule.uint8array().parseFrom('base64').required();
rule.uint8array().parseFrom('hex', 'base64');
```

「hex っぽい文字列」だけ見てバイトにしないときは [string](./string) + match または定長 [hash](./hash)。

共通チェーンは [共通チェーン](../chain)；[buffer](./buffer)、[file](./file)、[hash](./hash)、[string](./string)。
