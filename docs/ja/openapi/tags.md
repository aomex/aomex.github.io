---
outline: deep
---

# Tags によるグループ分け

OpenAPI は **tag** でインターフェースを、ドキュメントページのサイドバーの一群ずつに分けます。Swagger / Redoc / Scalar の左に見える「User」「Order」が tag です。aomex はルートを走査するとき、各インターフェースに tags を付けます。書いていないときの既定は、**ルートファイル名の最初の点より前の段**です。`user.router.ts` は `user` になり、サイドバーでは読めますが、業務名と合わないときは明示的に書くのがおすすめです。

一群のユーザーインターフェースに `tags: ['User']` を書いたあと、契約をもう一度生成すると、ドキュメント UI の左にこのグループが出ます。グループの説明、およびある内部ルートを隠すことも、このページで扱います。

ルートの書き方は [HTTP ルート](/ja/web/router) を見てください。生成手順は [OpenAPI を生成](/ja/openapi/)、どのページを選ぶかは [ドキュメント UI の選び方](/ja/openapi/choose-ui) です。生成時は本番と同じ `app`（`WebApp` インスタンス）を渡し、もう1つの `mount` を手書きしないでください。

## Router 上でまとめてタグを付ける

同じファイル、同じ業務ドメインのインターフェースは、`new Router` 上で一度書けば足ります。この `docs` は、そのファイルの各ルートへマージされます。

`src/routers/user.router.ts` を開きます（なければ新規作成）：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ // [!code focus:4]
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: 'ユーザー一覧' },
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  docs: { summary: 'ユーザー詳細' },
  action: async (ctx) => {
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

`src/web.ts` がすでに `export const app` しており、`mount` に `routers('./src/routers')` があることを確認します。[OpenAPI を生成](/ja/openapi/) に従って生成するか、ドキュメント UI を掛けて再読み込みします。

二条のルートは、ドキュメント上どちらも **User** グループに落ちるはずです。tags を書かず、ファイル名が `user.router.ts` なら、既定の tag は `user` です（生成器はファイル名の最初の `.` 以降を除く）。業務ドメインのファイルでは、サイドバーに出したい名前を明示的に書くのがおすすめです。

`pnpm start` のあと、インターフェース自体は tag に依存しません。[http://localhost:3000/users](http://localhost:3000/users) を開くと、これまでどおり `[]` を返します。tag はドキュメントのグループ分けだけに効きます。

## 1件のルートで上書き、または追加

メソッド級の `docs` と Router 級は浅いマージです。あとから書いたフィールドが先に書いたものを上書きします。`summary` だけ変えると、Router 上の `tags` は残ります。メソッド側にも `tags` を書くと、Router の tags を**丸ごと置き換え**、二つの配列を自動では繋ぎません。

ドメインをまたぐインターフェース（注文でもあり書き出しでもある）は、複数の名前を同じ配列に書きます：

```typescript
// src/routers/order.router.ts
import { Router } from '@aomex/web';

export const router = new Router({
  prefix: '/orders',
  docs: { tags: ['Order'] },
});

router.get('/export', {
  docs: { // [!code focus:4]
    tags: ['Order', 'Export'],
    summary: '注文を書き出す',
  },
  action: async (ctx) => {
    ctx.send('ok');
  },
});
```

もう一度生成すると、`GET /orders/export` は **Order** と **Export** の両方に出ます。メソッド上で `tags: ['Export']` と書き、`'Order'` を付け忘れると、このインターフェースは Order グループから消えます。

## tag 自体に説明を書く

ルート上の `tags: ['User']` は**名前**だけを出します。ドキュメント先頭でグループに一段の紹介（Markdown 可）を付けるには、`generateOpenapi` の `docs.tags` に同名の項目を宣言します。Console 書き出しの `openapi({ docs })` も同じフィールドを使います。

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: {
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
    tags: [ // [!code highlight]
      {
        name: 'User',
        description:
          'ユーザーとプロフィール。\n\n- 一覧のページングは **1** から\n- 詳細の 404 は存在しないことを示す',
      },
      { name: 'Order', description: '注文と履行' },
    ],
  },
});
```

生成が終わると、ルートで使っているのに `docs.tags` がまだ宣言していない名前は、ドキュメントへ補われます（`name` だけで description なし）。グループの文言や並びを制御したいなら、`docs.tags` に常用グループを先に書き切ります。`name` はルート上の文字列と完全に一致する必要があり、大文字小文字が違うと二つのグループになります。

より長い Markdown の書き方は [Markdown 記述](/ja/openapi/markdown) を見てください。

成功の確認：ドキュメント UI を開き、左の **User** を押すと、タイトルの下に書いた説明が出るはずです。説明が出ないときは、先に `name` がルートの tags と一致するか照合し、ドキュメント UI が新しい契約を読んでいるか確認します。

## ドキュメントに出さないルート

あるルートを契約に入れないときは、`docs: { showInOpenapi: false }` にします。たとえば自分で `/openapi.json` を出すその1件。その tags は使用済みリストに現れないので、このルートのせいで空のグループが増えることもありません。

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { // [!code focus:5]
    showInOpenapi: false,
    summary: 'OpenAPI 規範（内部用）',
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

`tags: ['Meta']` と書いても、このルートは契約に現れず、**Meta** グループが単独で増えることもありません。`pnpm start` のあとでも [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json) を開いて JSON を取れます。ドキュメント UI のサイドバーに無いだけです。

長い説明の書き方は [Markdown 記述](/ja/openapi/markdown) を見てください。ブラウザでグループの効果を見るなら、[Swagger UI](/ja/openapi/swagger-ui) · [Redoc UI](/ja/openapi/redoc-ui) · [Scalar UI](/ja/openapi/scalar-ui) を開きます。
