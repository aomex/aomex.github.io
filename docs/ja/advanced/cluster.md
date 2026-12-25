---
outline: deep
---

# マルチプロセスとスケールアウト

単一プロセスで多核を使い切れない、あるいは QPS を上げたいときは Node を複数起動します。やり方は三種だけ——**三択のどれか一つ**。重ねるとプロセス数が掛け算になります（例：`pm2-runtime` のうえに `clusterListen`、あるいはすでに PM2 cluster のサービスに K8s `replicas` を重ねる）：

| 選ぶ道              | 誰が fork / レプリカを立てるか                                                                       | アプリのエントリ                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **`pm2-runtime`**   | コンテナ内 PM2 が `instances` で fork                                                                | 普通の単一プロセス `listen`（イメージ `CMD` は `pm2-runtime`）                                        |
| **`clusterListen`** | アプリ内の Node 標準 `cluster`                                                                       | エントリを `clusterListen({ listen })` に——**別のプロセスマネージャを重ねない**                       |
| **replicas**        | Compose / K8s / マネージド / PaaS / リバプロ複数 upstream / systemd 複数 unit… が独立プロセスを N 本 | 各本は普通の単一プロセス `listen`；イメージ / unit で **`pm2-runtime` も `clusterListen` も重ねない** |

二層の役割：

| 層                                     | 役割                                                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **誰がプロセス／レプリカを管理するか** | 三択のうち選んだ側：起動数・再起動・ローリング                                                                       |
| **アプリのエントリに何を書くか**       | replicas または `pm2-runtime`：**1 プロセスで `app.listen` は 1 回**；`clusterListen` を選んだときだけエントリを包む |

メモリ上のレート制限、memory キャッシュ、プロセス内 Map は**プロセス間で共有されません**。複数レプリカではカウントと session は Redis など外部ストアへ。 [レート制限](/ja/web/security/rate-limit) · [キャッシュ](/ja/core/cache) を参照。

## 選び方

| 方式                            | 向いている場面                                                                                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`pm2-runtime`（コンテナ内）** | すでにコンテナ化。**1 コンテナ多プロセス**（cluster）を PID 1 で回したいとき                                                                                                  |
| **`clusterListen`**             | 単機 / VM。Node 標準 `cluster` を使い、別プロセスマネージャなし                                                                                                               |
| **replicas**                    | 単一プロセスを横に N 本：Compose `scale` / Swarm、K8s `replicas` / HPA、マネージドレプリカ、PaaS インスタンス数；ベアメタルならリバプロ複数 upstream または systemd 複数 unit |

以下、シナリオ別に展開します。replicas の各形は同じ原則（エントリは単一プロセス、拡縮は外任せ）。クラウドコンソールの「レプリカ / instances」はベンダーごとに繰り返しません。

## 単一プロセスのエントリ（replicas と pm2-runtime で共通）

**replicas** または **`pm2-runtime`** を選んだとき、エントリは普通の単一プロセス listen。イメージの `CMD`、systemd の `ExecStart`、リバプロ背後の各 Node はこのファイルを指せばよい（`pm2-runtime` もこのエントリを走らせ、コンテナ内でだけ fork）。`clusterListen` を選んだ場合は次節の書き方にし、この素の `listen` と混ぜない：

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});
app.on('exit', (code) => {
  process.exit(code);
});
app.http({ keepAliveTimeout: 61_000 }).listen(process.env.PORT || 3000);
```

シャットダウンは [グレースフルシャットダウン](/ja/web/#shutdown) と揃えます。オーケストレータやプロセスマネージャが `SIGTERM` を送り、接続を捌いて `exit` が発火したあと、エントリで `process.exit(code)` します。

## pm2-runtime（コンテナ内）

三択のうちこれ：すでにコンテナ化していて、**1 コンテナ内**で複数 Node を回したい（多核を使い切る）ときは **`pm2-runtime`**。フォアグラウンド PID 1 向け（`SIGTERM` を受け、コンテナ寿命に追従）。業務エントリは上の単一プロセス `listen` のまま。インスタンス数は `ecosystem.config.mjs`。スキャフォールド `--cluster=pm2` がこの設定と Dockerfile `CMD` を出す。

```js
// ecosystem.config.mjs
export const apps = [
  {
    name: 'api',
    script: 'src/web.js',
    instances: 'max', // または具体的な数、例: 4
    exec_mode: 'cluster',
    node_args: '--config-file=node.config.json --env-file-if-exists=.env',
  },
];
```

```dockerfile
# Dockerfile：コンテナ内で PID 1。ホストで pm2 start しない
CMD ["./node_modules/.bin/pm2-runtime", "ecosystem.config.mjs"]
```

依存に `pm2`（`pm2-runtime` を提供）。`instances: 'max'` はだいたい CPU 相当。数値の方が制御しやすい。この道を選んだら **`clusterListen` を重ねない**。同じサービスに replicas（`compose --scale` / K8s 複数レプリカ）も**重ねない**——三択、重ねるとプロセス数が掛け算になる。ローカル開発は単一プロセス `node src/web.ts` のままでよい。本番はイメージ内の `pm2-runtime`。

## clusterListen

三択のうちこれ：`pm2-runtime` もオーケストレーション / systemd 複数レプリカも使わず、単機で Node 標準 `cluster` を使うときは `@aomex/web` の `clusterListen`：primary は `fork` とシグナル受信のみ、**実際の `listen` は worker だけ**。`WebApp.listen` 自体は変えず、worker 内は従来どおりのシャットダウン経路です。

App の構築と `listen` を `listen` コールバックに入れ、primary で業務初期化を無駄に走らせないようにします。**各 worker** は `WebApp` の `exit` を購読し自分で `process.exit(code)` する（フレームワークは自動終了しない）：

```typescript
import { clusterListen, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

clusterListen({
  // [!code focus:18]
  workers: 'max', // または具体的な数、例：4
  listen: async () => {
    const app = new WebApp({
      logger,
      language: { mode: 'fixed', language: 'zh-CN' },
      proxyIP: { mode: 'detect' },
      mount: [routers('./src/routers')],
    });
    app.on('exit', (code) => {
      process.exit(code);
    });
    app.http({ keepAliveTimeout: 61_000 }).listen(process.env.PORT || 3000);
  },
});
```

`workers: 'max'` は `os.availableParallelism()` を使用。`Math.min(4, availableParallelism())` で上限をかけることもできます。primary が `SIGINT` / `SIGTERM` を受けると各 worker を `disconnect` し、終了を待ってから（タイムアウトで `SIGKILL`）`process.exit` します。

既定では worker が**予期せず落ちると再 fork** します（`respawn: true`）。ローカルで「1 個落ちたら止めたい」、本番で再起動回数を制限したいときは同じ設定に書き込みます。`onListening` / `onExit` は **primary** だけで動き、ログに向きます：

```typescript
clusterListen({
  // [!code focus:14]
  workers: 4,
  respawn: true,
  respawnDelay: 2_000, // 再 fork 前の待ち（ミリ秒）；既定 1000
  maxRespawns: 10, // 予期しない再起動の上限；超過で primary はコード 1 終了。未設定なら無制限
  shutdownTimeout: 10_000, // シャットダウン待ち、超過で強制終了；既定 5000、WebApp shutdown.timeout 以上推奨
  onListening: (worker, address) => {
    logger.info(`worker ${worker.process.pid} listening ${address.port}`);
  },
  onExit: (worker, code, signal) => {
    logger.warn(
      `worker ${worker.process.pid} exit code=${code} signal=${signal}`,
    );
  },
  listen: async () => {
    const app = new WebApp({
      logger,
      language: { mode: 'fixed', language: 'zh-CN' },
      proxyIP: { mode: 'detect' },
      mount: [routers('./src/routers')],
    });
    app.on('exit', (code) => {
      process.exit(code);
    });
    app.http({ keepAliveTimeout: 61_000 }).listen(process.env.PORT || 3000);
  },
});
```

自動再起動を完全に止める：`respawn: false`。意図的シャットダウンや `disconnect` による終了は** respawn されません**；予期しないクラッシュだけが上記ポリシーで再起動されます。

| オプション               | 役割                                                       | デフォルト                                     |
| ------------------------ | ---------------------------------------------------------- | ---------------------------------------------- |
| `workers`                | 数、または `'max'`                                         | （必須）                                       |
| `listen`                 | **worker のみ**で呼ぶ：App 構築と `listen`                 | （必須）                                       |
| `respawn`                | worker が予期せず落ちたあと再 `fork` するか                | `true`                                         |
| `respawnDelay`           | 再 fork 前の待ち（ミリ秒）                                 | `1000`                                         |
| `maxRespawns`            | 意図しない再起動の上限；超過で primary がコード `1` で終了 | 制限なし                                       |
| `shutdownTimeout`        | シャットダウン待ち、超過で強制終了                         | `5000`（WebApp `shutdown.timeout` と同じ既定） |
| `onListening` / `onExit` | primary で worker の listen / 終了を観察                   | —                                              |

::: warning
三択：すでに `pm2-runtime` または replicas（リバプロ複数インスタンス、systemd 複数 unit、Docker / マネージド / K8s / PaaS）を選んでいるときは **`clusterListen` を重ねない**。意図的シャットダウンや `disconnect` による終了は respawn されない。予期しないクラッシュだけが上記ポリシーで再起動される。
:::

## Nginx をどこに置くか（replicas）

**replicas** を選ぶと、前段にリバースプロキシ（Nginx / Caddy / HAProxy…）を置いて流量を振り分けることが普通です。プロキシが Node に対して**どの位置**にあるかで、upstream / バックエンドの書き方が変わります。位置を間違えると繋がらないか、常に 1 台にしか当たりません。

先に対照してから下を写してください。

| Nginx（プロキシ）の位置 | 各レプリカへのつなぎ方 |
| ----------------------- | ---------------------- |
| **同一ホスト**ベアメタル / systemd 複数ポート | upstream に `127.0.0.1:3001`、`3002`… を手書き |
| **複数ホスト** / 複数 VM | 各機の `IP:PORT` を upstream に |
| **Compose / Swarm 同一スタック** | `server web:3000;` を 1 行。Docker DNS が全レプリカ IP を返す |
| **ホスト** Nginx → **コンテナ**内 Node | まず Nginx も同じ Docker ネットワークへ（上一行）。ホストに残すならコンテナごとに**別のホストポート**を publish して upstream に列挙（`--scale` とは相性が悪い。同一スタックの方が楽） |
| **Kubernetes** | Ingress（またはクラウド LB）→ **Service** → Pod。Pod IP を**手書きしない** |

どれでも WebApp の [proxyIP](/ja/web/) を正しく。でないとレート制限キーや監査ログにプロキシアドレスが出ます。Caddy / HAProxy / Traefik も同じで、位置が「IP 列挙・サービス名・Service」のどれかを決めます。

### 同一ホスト：ポート手書き

ベアメタルや systemd 複数 unit：Node ごとに `PORT`。Nginx が同じホストなら upstream にローカルポートを並べます。

```nginx
upstream aomex {
  least_conn;
  server 127.0.0.1:3001;
  server 127.0.0.1:3002;
  server 127.0.0.1:3003;
}

server {
  listen 80;
  location / {
    proxy_pass http://aomex;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

拡張＝プロセスを増やして upstream を直す。ヘルスチェックと drain はプロキシかデプロイ脚本。複数ホストなら `127.0.0.1` を各機のプライベート IP に差し替え、`location` はそのまま。

systemd 複数 unit は同一ホストの定番（起動時自動、journal）。インスタンスごとに `PORT`、手前は上の Nginx：

```ini
# /etc/systemd/system/aomex@.service の抜粋
[Service]
Environment=PORT=%i
ExecStart=/usr/bin/node /opt/aomex/dist/main.js
Restart=on-failure
KillSignal=SIGTERM
TimeoutStopSec=15
```

```bash
systemctl enable --now aomex@3001 aomex@3002 aomex@3003
```

`TimeoutStopSec` はアプリの `shutdown.timeout` を上回るように。`ExecStart` に `clusterListen` や `pm2-runtime` を**重ねない**でください。

### Compose 同一スタック：サービス名 1 本

イメージ内は**1 プロセス 1 回の `app.listen`**。レプリカ数は Compose / Swarm。Nginx と `web` が**同じ compose ネットワーク**なら 80/443 だけ公開し、サービス名でプロキシ — Docker DNS が**同名サービスの全レプリカ**を解決するので、`3001`/`3002`/`3003` の手書きは**不要**。

```yaml
# compose.yaml
services:
  web:
    build: .
    environment:
      PORT: '3000'
    # ホストに publish しない；compose ネットワークのみ
    deploy:
      replicas: 3 # [!code highlight]

  nginx:
    image: nginx:alpine
    ports:
      - '80:80'
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf:ro
    depends_on:
      - web
```

```bash
docker stack deploy -c compose.yaml aomex
# ローカルに Swarm なし、一時的なレプリカ試験：
# docker compose up --scale web=3 -d
```

`deploy` は Swarm 意味論。`docker stack deploy`（または互換ツール）だけがファイルどおり複数レプリカを起動。普通の `docker compose up` は **`deploy` を無視しがち**なので、`--scale web=3` で試せます。

```nginx
# nginx.conf（web と同じネットワーク）
events {}

http {
  upstream aomex {
    server web:3000; # [!code highlight]
  }

  server {
    listen 80;

    location / {
      proxy_pass http://aomex;
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme;
    }
  }
}
```

OSS Nginx は既定で**起動 / reload 時**にホスト名を解決してキャッシュします。レプリカ起動後に Nginx を起動（`depends_on: web`）ならラウンドロビンできます。その後 `scale` で増減したら **`nginx -s reload`**（または Nginx コンテナ再起動）で再解決。reload しないと peer 一覧が古いままです。

スケール後も **reload なし**で追従したい場合は Docker DNS（`resolver 127.0.0.11`）+ 変数形式の `proxy_pass`（`set $upstream web; proxy_pass http://$upstream:3000;`）で `valid` 周期に再解決。多くの同一スタックでは upstream + スケール後 reload で十分です。

Traefik / Caddy など Docker provider 付きはラベルでレプリカを発見し、手 reload が不要なことが多いです。

### ホスト Nginx → コンテナ Node

Nginx がホスト、Node がコンテナのとき、ホストは既定で compose サービス名 `web` に**届きません**。楽なのは Nginx も同一スタックへ（前節）。ホストに残すなら：

1. コンテナごとに**別のホストポート**をマップ（例 `3001:3000`、`3002:3000`）し、upstream に `127.0.0.1:3001`… — 「同一ホスト：ポート手書き」と同じ。
2. 1 本の `ports: ["3000:3000"]` に `--scale web=3` を普通の Compose で掛けても、区別できるホストポートが自動では増えません。Swarm ingress 公開は別物で設定も重いです。

`docker network connect` でホスト Nginx をアプリネットワークへ入れれば、`server web:3000` に戻せます（同一スタック相当）。

### Kubernetes：Ingress → Service

同じく **replicas**：Pod 内単一プロセス、レプリカ数は Deployment。経路は **Ingress（またはクラウド LB）→ Service → Endpoints（Pod）**。Ingress には Service 名だけ。Pod IP を Nginx に**書かない**。

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: aomex-web
spec:
  replicas: 3 # [!code highlight]
  selector:
    matchLabels:
      app: aomex-web
  template:
    metadata:
      labels:
        app: aomex-web
    spec:
      containers:
        - name: web
          image: your-registry/aomex-web:latest
          ports:
            - containerPort: 3000
---
apiVersion: v1
kind: Service
metadata:
  name: aomex-web
spec:
  selector:
    app: aomex-web
  ports:
    - port: 80
      targetPort: 3000
---
# ingress-nginx 利用時：バックエンドは Service のみ
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: aomex-web
spec:
  ingressClassName: nginx
  rules:
    - host: api.example.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: aomex-web # [!code highlight]
                port:
                  number: 80
```

プローブと `terminationGracePeriodSeconds` はアプリの `shutdown.timeout` より大きく（少なくともカバー）。でないとオーケストレータが先に強制終了します。HPA は CPU / カスタムメトリクスで `replicas` を増減し、アプリコードも Ingress バックエンド名も変更不要です。

マネージドコンテナ（AWS ECS/Fargate、Google Cloud Run、Azure Container Apps、Alibaba ACK/SAE など）は「レプリカ、ローリング、プローブ、前面 LB」をコンソールまたは Terraform に集約。届けるのは**単一プロセスイメージ**、スケールと公開はプラットフォームへ。Nomad なども「job レプリカ × 単一プロセスタスク」は同じモデルです。

replicas を選んだら、イメージエントリで **`clusterListen` や `pm2-runtime` を走らせない**（それらは別の二択）。シャットダウンは `SIGTERM` と [グレースフルシャットダウン](/ja/web/#shutdown) に合わせる。

## PaaS 水平スケール

同じく **replicas**：Fly.io Machines、Render services、Heroku dynos などは「インスタンス数」で拡張。プラットフォームが複数プロセスを起動してトラフィック分配。リポジトリのエントリは単一プロセス `listen` のまま、プラットフォームの scale / instances 設定で数を調整し、`pm2-runtime` や `clusterListen` を重ねない。

## 次のステップ

- [アプリケーションエントリ](/ja/web/)：`listen` / `shutdown` / proxyIP
- [レート制限](/ja/web/security/rate-limit)：複数レプリカでは共有 store
- [キャッシュ](/ja/core/cache)：session と Redis アダプタ
