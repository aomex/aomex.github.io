---
outline: deep
---

# Bearer 戦略

いちばん多いフロントの形：`Authorization: Bearer <token>`。サーバーは不透明 token をユーザー对象に換える。検証失敗は **401**。ローカルで署名検証し DB 参照を減らしたいなら [JWT 戦略](/ja/plugins/auth-jwt-strategy) だが、失効や権限変更は別途の工夫が要ることが多い。

`AuthBearerStrategy` を設定する：リクエストから token を取り、`onLoaded` で業務上の身元に換える。ロールが要るときは `onAuthorize` で比較。業務では `ctx.auth.bearer.data` を読む（生 token 文字列ではない）。

## インストール

Bearer は `@aomex/auth` 本体に含まれる。サブパスから import。

```bash
pnpm add @aomex/auth
```

```typescript
import { AuthBearerStrategy } from '@aomex/auth/bearer';
```

## onLoaded と Router の載せ方

```typescript
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';
import { Router } from '@aomex/web';

const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token, ctx) => {
        const row = await db.tokens.find(token);
        if (!row) {
          return false;
        }
        return { userId: row.userId, role: row.role };
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});

const router = new Router({ // [!code focus:10]
  mount: [auth.authenticate('bearer')], // [!code highlight]
});

router.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.bearer.data);
  },
});

router.delete('/posts/:id', {
  mount: [auth.authenticate('bearer').authorize(10)],
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

ログイン API（`authenticate` なし）で token を発行：

```typescript
router.post('/login', { // [!code focus:13]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const user = await verifyPassword(ctx.body);
    if (!user) {
      return ctx.throw(401, 'invalid credentials');
    }

    const token = auth.strategy('bearer').signature('sha256', user.id); // [!code highlight]
    await saveSession(token, { userId: user.id, role: user.role });
    ctx.send({ token });
  },
});
```

`signature` が作るのは**不透明**なランダム列（業務キーを混ぜてドメイン分離可）。**JWT ではない**。ログインルート自体に `authenticate` を載せない。

認証成功後：

```typescript
ctx.auth.bearer // { token: string; data: T }
```

`T` は `onLoaded` 成功時に返すオブジェクトの形。`authorize('bearer', n)` の `n` の型は `onAuthorize` 定義に従う。

`onAuthorize` はインスタンスメソッド（`this.getIdentity()`）でもカリー化でもよい——どちらか一方。型は戦略定義に追従する：

```typescript
onAuthorize: (minRole: number) => {
  return (identity) => {
    return identity.role >= minRole;
  };
},
```

## 複数ソースで token を取る

`onLoaded` は必須：Redis/DB で token をユーザーに換え、見つからなければ `false` → **401**。既定は `Authorization` の Bearer のみ（本番では第一選択）。埋め込みページなどヘッダを付けられないときだけ query / cookie / body を足す——query・body はアクセスログや Referer に残りやすい。避けられるなら避ける。ログイン状態だけでロールを要らないときは `onAuthorize` を省略できる。

`tokenLoaders` の典型：

- `{ type: 'header', key: 'authorization' }` — `Bearer <token>` の二段式のみ。生 token だけはここに載せない
- `{ type: 'body' | 'query' | 'cookie', key: 'access_token' }` — ヘッダが無理なときの妥協

```typescript
new AuthBearerStrategy({
  tokenLoaders: [ // [!code highlight]
    { type: 'header', key: 'authorization' },
    { type: 'query', key: 'access_token' },
  ],
  onLoaded: async (token) => {
    const session = await cache.getSession(token);
    return session || false;
  },
});
```

`Authorization` ヘッダを付けられないがブラウザが cookie を書けるとき（`HttpOnly` / `Secure` に注意）、cookie から token：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'cookie', key: 'access_token' }],
  onLoaded: async (token) => {
    const session = await cache.getSession(token);
    return session || false;
  },
});
```

まれに JSON body に token（レガシークライアントなど）。該当ルートは先に `body()` を載せ、key とフィールド名を一致させる：

```typescript
new AuthBearerStrategy({
  tokenLoaders: [{ type: 'body', key: 'access_token' }],
  onLoaded: async (token) => {
    const session = await cache.getSession(token);
    return session || false;
  },
});
```

OpenAPI を生成するとき、`auth.authenticate('bearer')` を載せた同じ `WebApp` を `generateOpenapi({ app })` に渡すと Bearer セキュリティがドキュメントに出る。総合入口は [認証](/ja/plugins/auth)。

`onLoaded` が `false` なら未ログイン。独自ステータスが要らない限り業務例外で代用しない。自己完結 JWT は [JWT 戦略](/ja/plugins/auth-jwt-strategy)。JWT を不透明 Bearer 文字列として検証しない。

## 関連

- [認証](/ja/plugins/auth)
- [JWT 戦略](/ja/plugins/auth-jwt-strategy)
- [OpenAPI の生成](/ja/openapi/)