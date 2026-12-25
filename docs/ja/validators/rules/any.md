---
outline: deep
---

# rule.any()

プラグインの `settings`、監査ログの before / after、移行期にまだ形が言い切れないフィールド：形はしばらく決められないが、値は必ず現れる。`rule.any()` は**形をほとんど制約しません**。値が「ある」とみなされれば、そのまま受け取ります。

通過後の型はとても広くなります（よくある JSON 形のユニオン。エディタの推論を基準にしてください）。OpenAPI も曖昧になります。結果を使うとき、自分でもう一度狭めるか、より具体的なルールへ替えることがよくあります。専用チェーンメソッドはありません。任意 / 既定値は [共通チェーン](../chain)。

キー名は自由だが各値の型が同じなら [record](./record)。既知の形が複数あるなら [oneOf](./one-of)。対外 API で長く `rule.any()` を使うと、フロントもドキュメントも本当の形が見えません。結合確認が終わったら [object](./object) または [record](./record) に替えてください。

この断片を `src/schemas/plugin.schema.ts` に貼ります。

```typescript
import { rule, schema } from '@aomex/common';

export const pluginBody = schema({
  name: rule.string(),
  settings: rule.any().optional(), // [!code highlight]
});
```

`{ name: 'ocr', settings: { limit: 10 } }` も `{ name: 'ocr', settings: ['a', 'b'] }` も通ります。`name` が欠けていると、[リクエストボディ](/ja/web/body) に載せたあとふつう **422** です。`settings` 自体は、形のせいで失敗することはほとんどありません。ルートに載せたあと、`name` は string で、`settings` は自分で狭めるか、具体的なルールへ替えます。
