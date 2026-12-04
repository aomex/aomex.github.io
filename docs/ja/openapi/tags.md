---
outline: deep
---

# Tags によるグループ分け

OpenAPI は **tag** でインターフェースをサイドバーグループに分けます（Swagger / Redoc の左列）。aomex はルートをスキャンするとき各 operation に tags を付けます。未指定時のデフォルトは**ルートファイル名**（拡張子なし）です。

## Router でまとめて tag を付ける

同一ファイル・同一ドメインの API は `new Router` で一度書けばよく、そのファイル内の各ルート `docs` に浅いマージで入ります：

```typescript
import { Router } from '@aomex/web';

export const router = new Router({ // [!code focus:4]
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/', {
  docs: { summary: '用户列表' },
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  docs: { summary: '用户详情' },
  action: async (ctx) => {
    ctx.send({ id: 1 });
  },
});
```

両ルートともドキュメント上は **User** グループです。ファイル名が `user.router.ts` で tags を書かないとデフォルト tag は `user.router`——可読性が低いので、業務ドメインのファイルでは明示を推奨します。

## 単一ルートで上書き・ドメイン追加

メソッド級 `docs` と Router 級は**浅いマージ**（後勝ち）。`summary` だけ変えると Router の `tags` は残ります；メソッド側も `tags` を書いたら Router の tags は**丸ごと置き換え**で、配列は自動マージされません。

```typescript
export const router = new Router({
  prefix: '/orders',
  docs: { tags: ['Order'] },
});

router.get('/export', {
  docs: { // [!code focus:4]
    tags: ['Order', 'Export'], // [!code highlight]
    summary: '导出订单',
  },
  action: async (ctx) => {
    ctx.send('ok');
  },
});
```

ドメインをまたぐ API（注文かつエクスポート）は同じ `tags` 配列に複数名を入れます。

## tag 自体の説明文

ルートの `tags: ['User']` は**名前**だけです。ドキュメント先頭でグループ説明（Markdown 可）を付けるには、`generateOpenapi` の `docs.tags` に同名項目を宣言します：

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: { // [!code focus:12]
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
    tags: [
      {
        name: 'User',
        description: '用户与资料。\n\n- 列表分页从 **1** 起\n- 详情 404 表示不存在', // [!code highlight]
      },
      { name: 'Order', description: '下单与履约' },
    ],
  },
});
```

生成後、ルートで使われたが `docs.tags` に無い名前は `document.tags` に**自動補完**されます（`name` のみ、`description` なし）。文言や並びを制御したいグループは `docs.tags` に先に書いておきます。

より長い Markdown（見出し・リスト・リンク）は [Markdown 文案](/ja/openapi/markdown)。

## showInOpenapi との関係

契約に入れたくないルートは `docs: { showInOpenapi: false }`（自作 `/openapi.json` など）。tags は used 一覧に入らず、空グループも増えません。

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: {
    showInOpenapi: false,
    summary: 'OpenAPI 规范（仅供内部）',
    tags: ['Meta'],
  },
  action: async (ctx) => {
    const document = await generateOpenapi({
      routers: './src/routers',
      app,
      docs: {
        openapi: '3.2.1',
        info: { title: 'My API', version: '1.0.0' },
      },
    });
    ctx.send(document);
  },
});
```

Router に `tags: ['Meta']` があっても、このルートは契約に現れず、**Meta** グループだけが増えることもありません。

## 次のステップ

- [Markdown 文案](/ja/openapi/markdown)：`info` / ルート `description` の長文
- [OpenAPI の生成](/ja/openapi/)：`generateOpenapi` と `app`
- [Swagger UI](/ja/openapi/swagger-ui) · [Redoc UI](/ja/openapi/redoc-ui)：ブラウザでグループを確認