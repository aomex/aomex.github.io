---
outline: deep
---

# JWT 戦略

「自己完結」トークンを使うとき：ゲートウェイやサービスがローカルで署名検証し、Redis 参照を減らす。失効は短い TTL、リフレッシュ、ブラックリストが典型。payload にパスワードを入れない。サーバーが任意 session をいつでも無効化したいなら [Bearer + セッション保存](/ja/plugins/auth-bearer-strategy) の方が扱いやすいことが多い。

`@aomex/auth-jwt-strategy` を入れ、秘密鍵と `onVerified` を設定。Router に `authenticate('jwt')`、業務では `ctx.auth.jwt`（`onVerified` の戻り値そのもの。`{ token, data }` 形式ではない）。

## インストール

```bash
pnpm add @aomex/auth
pnpm add @aomex/auth-jwt-strategy
```

## secret と onVerified

```typescript
import { Auth } from '@aomex/auth';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';
import { Router } from '@aomex/web';

const auth = new Auth({
  strategies: {
    jwt: new AuthJwtStrategy({
      secret: process.env.JWT_SECRET!,
      onVerified: (payload) => {
        // [!code highlight]
        return {
          userId: String(payload.sub),
          roles: (payload.roles as string[]) ?? [],
        };
      },
      onAuthorize(level: number) {
        const identity = this.getIdentity();
        return identity.roles.includes('admin') || level <= 1;
      },
    }),
  },
});

export const router = new Router({
  mount: [auth.authenticate('jwt')],
});

router.get('/me', {
  mount: [auth.authorize('jwt', 1)],
  action: async (ctx) => {
    ctx.send({ userId: ctx.auth.jwt.userId });
  },
});
```

ログインやリフレッシュ時に action で発行：

```typescript
const token = auth
  .strategy('jwt')
  .signature({ sub: user.id, roles: user.roles }, { expiresIn: '7d' });
```

## ctx.auth の形と Bearer との違い

| 戦略   | `ctx.auth[name]` のおおよその形   |
| ------ | --------------------------- |
| Bearer | `{ token, data }`           |
| JWT    | `onVerified` が返すオブジェクトそのもの |

JWT ルートでは `ctx.auth.jwt.userId` が一般的で、`ctx.auth.jwt.data.userId` ではない。Bearer の `ctx.auth` 形と混ぜない——戦略移行時は取值パスを変える。

`authorize('jwt', level)` の引数型は `onAuthorize` 定義に従う。

::: warning
パスワードなど機微フィールドを JWT payload に書かない。ペイロードはデコードで読める。識別子とロールだけに留める。
:::

## 検証の厳格化と失効

本番ではアルゴリズムと audience を固定し、想定外のアルゴリズムを受けない。`onVerified` でブラックリストを照会。ヒットなら `false` → **401**。

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' }, // [!code highlight]
  onVerified: (payload) => {
    if (isRevoked(payload.jti)) {
      return false;
    }
    return {
      userId: String(payload.sub),
      roles: (payload.roles as string[]) ?? [],
    };
  },
});
```

token の既定取得は `Authorization` Bearer。SPA が JWT を Cookie に載せる、デバッグで query に載せるときは **`tokenLoaders`**（配列順に試し、ヒットで確定）：

```typescript
new AuthJwtStrategy({
  secret: process.env.JWT_SECRET!,
  verifyOptions: { algorithms: ['HS256'], audience: 'api' },
  tokenLoaders: [
    // [!code focus:3]
    { type: 'cookie', key: 'access_token' },
    { type: 'query', key: 'access_token' },
  ],
  onVerified: (payload) => {
    return { userId: String(payload.sub) };
  },
});
```

管理 API のロール遮断は引き続き `onAuthorize`。インスタンスメソッドで `this.getIdentity()`。非対称鍵・旧鍵ローテーションなどは [上級：カスタム認証戦略](/ja/advanced/auth-strategy)。

検証失敗時はサーバー時刻の同期を疑う。失効に銀の弾は無い。短い `expiresIn` + リフレッシュ API がよくある組み合わせ。ブラックリストは自前で維持。

## 関連

- [認証](/ja/plugins/auth)
- [Bearer 戦略](/ja/plugins/auth-bearer-strategy)
- [OpenAPI の生成](/ja/openapi/)