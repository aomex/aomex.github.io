---
outline: deep
---

# API Key 戦略

スクリプト、パートナー、内部サービス向けに「鍵があれば呼べる」経路を用意する。`AuthApiKeyStrategy` はヘッダ（または設定した query/cookie）から**生**のキーを読み、アプリのアイデンティティにマッピングする——Bearer のような二段式では**ない**。エンドユーザーのログインは [Bearer](/ja/web/auth/auth-bearer-strategy) か [JWT](/ja/web/auth/auth-jwt-strategy) を使う。

`x-api-key`（またはカスタムヘッダ）を検証し、通過後は業務で `ctx.auth.apiKey`。オープン API はユーザーログイン用ドメインと別 Router プレフィックスに分けると整理しやすい。

## インストール

Bearer と同様、`@aomex/auth` 本体を使う。

```bash
pnpm add @aomex/auth
```

```typescript
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
```

## オープン API 用 Router

```typescript
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
import { Router } from '@aomex/web';

const auth = new Auth({
  strategies: {
    apiKey: new AuthApiKeyStrategy({
      onLoaded: async (key) => {
        const app = await clients.verify(key);
        if (!app) {
          return false;
        }
        return { appId: app.id, scopes: app.scopes };
      },
    }),
  },
});

const openApi = new Router({
  prefix: '/open',
  mount: [auth.authenticate('apiKey')], // [!code highlight]
});

openApi.get('/usage', {
  action: async (ctx) => {
    ctx.send({ appId: ctx.auth.apiKey.data.appId });
  },
});
```

ユーザーの Bearer と併用するときは戦略名が別々。別 Router に載せればよい。

成功後：

```typescript
ctx.auth.apiKey // { key: string; data: T }
```

`authorize('apiKey', …)` の追加引数の型は Bearer と同様、書いた `onAuthorize` から来る。`onAuthorize` 無しなら、多くは「有効な key があるか」だけ。

## 複数ソースで Key を取る・レート制限の次元

`onLoaded` は必須：key を検証しアプリのアイデンティティを返す。既定はヘッダ `x-api-key` のみ。header / query / cookie を順に試すときは `keyLoaders`。scope やプランでもう一段絞るなら `onAuthorize` を足す。

サポートする loader：header（ヘッダの生値、key 名は小文字で照合）、query（ログに残りやすいので注意）、cookie。**body から Key は読まない**——秘密がリクエスト body ログに載るのを避ける。本番は header を優先。

```typescript
new AuthApiKeyStrategy({
  keyLoaders: [ // [!code highlight]
    { type: 'header', key: 'x-api-key' },
    { type: 'query', key: 'api_key' },
  ],
  onLoaded: async (key) => {
    return lookup(key);
  },
});
```

新しいオープンプラットフォームクライアントを発行するとき、戦略インスタンスの `signature()` で不透明 Key を生成（ダイジェストアルゴリズムと業務 id でドメイン分離可）、DB にはハッシュで保存：

```typescript
router.post('/open/clients', {
  action: async (ctx) => {
    const app = await createAppRecord(ctx.body);
    const rawKey = auth.strategy('apiKey').signature('sha256', app.id);
    await storeApiKeyHash(app.id, rawKey);
    ctx.send({ appId: app.id, apiKey: rawKey });
  },
});
```

scope でさらに絞るときは `onAuthorize` を足す。Bearer と同様インスタンスメソッドかカリー化：

```typescript
new AuthApiKeyStrategy({
  onLoaded: async (key) => {
    return lookup(key);
  },
  onAuthorize(requiredScope: string) {
    const identity = this.getIdentity();
    return identity.scopes.includes(requiredScope);
  },
});

openApi.delete('/resources/:id', {
  mount: [auth.authenticate('apiKey').authorize('write')],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

[@aomex/rate-limit](/ja/web/security/rate-limit) と組み合わせると key 単位のクォータにしやすい——通常はレート制限の前に認証が終わっているか、自分で header から key を読む：

```typescript
rateLimit({
  id: (ctx) => { // [!code highlight]
    return ctx.auth.apiKey?.key ?? ctx.request.ip;
  },
});
```

OpenAPI には apiKey scheme が注入される。`in` / `name` は一般に**最初の** keyLoader から取る。

::: warning
鍵が漏れたら権限も漏れる。DB はハッシュ保存、ローテーションを用意し、平文で長期保管しない。API Key は C 向けログインの代替ではない。エンドユーザー製品は Bearer/JWT。
:::

ユーザーの session と API Key を同じルート群に混ぜない。オープン API は別 prefix + `authenticate('apiKey')` の方が明確。

## 関連

- [認証](/ja/web/auth/)
- [Bearer 戦略](/ja/web/auth/auth-bearer-strategy)
- [レート制限](/ja/web/security/rate-limit)