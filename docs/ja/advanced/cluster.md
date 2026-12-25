---
outline: deep
---

# マルチプロセスとスケール

一台のマシンの Node は、既定では**一つのプロセス**だけを動かし、ふつうは CPU の一コアしか使い切れません。API が増え、コアが余っているときは、Node を同時に何本か動かします。広げ方は三種だけで、**そのうち一種だけを選びます**。重ねるとプロセス数が掛け算になります。たとえばコンテナの中ですでに `pm2-runtime` で 4 プロセスを起こし、外側でさらに `--scale` 3 份のコンテナを立てると、実際は 12 プロセスになり、ポート、メモリ、データベース接続が乱れます。

初めてスケールするときは、いまの入口が普通の `app.listen(...)` で、サービスが単プロセスで動くことを先に確認します。入口の書き方は [Web アプリ入口](/ja/web/) を見てください。そのあと下の表から道を一つ選び、このページの対応する節を最後までやります。

| 選ぶ道 | 複数プロセスを誰が起こすか | アプリ入口に何を書くか |
| --- | --- | --- |
| [`pm2-runtime`](#コンテナで-pm2-runtime-を使って複数プロセスを起動する) | コンテナ内の [PM2](https://pm2.keymetrics.io/) が設定に従って fork | 引き続き単プロセスの `listen`。イメージの `CMD` を `pm2-runtime` に切り替える |
| [`clusterListen`](#clusterlisten) | アプリ内で Node 付属の [cluster](https://nodejs.org/api/cluster.html) | 入口を `clusterListen({ listen })` に変える。外側でプロセス管理器を重ねない |
| [オーケストレーションのレプリカ](#オーケストレーションで単プロセスを複数起動する) | [Docker Compose](https://docs.docker.com/compose/)、[Kubernetes](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)、クラウドのマネージド、手前の [Nginx](https://nginx.org/en/docs/) | 各インスタンスは普通の単プロセス `listen`。イメージの中で `pm2-runtime` や `clusterListen` を動かさない |

二層の分担を先に分けます。

- **プロセス / レプリカを誰が管理するか**：何份起こすか、落ちたら起こすか、ローリング公開するかは、選んだ側に任せる。
- **アプリ入口に何を書くか**：オーケストレーションのレプリカまたは `pm2-runtime` を選んだときは、一份のプロセスの中で `app.listen` を一度だけする。`clusterListen` を選んだときだけ、入口を一層包む。

メモリ上のレート制限、memory キャッシュ、プロセス内の Map は、プロセスをまたいで**共有されません**。複数プロセスのときは、カウントと session を Redis などの外置きストレージへ替えます。[レート制限](/ja/web/security/rate-limit)、[キャッシュ](/ja/core/cache) を見てください。

## 先に道を選ぶ

| 方式 | 向いていること |
| --- | --- |
| `pm2-runtime`（コンテナ内） | すでに [Docker](https://docs.docker.com/) で梱包していて、**一つのコンテナの中**で Node を複数本動かし、このマシンのコアを使い切りたい |
| `clusterListen` | 単機または仮想マシンで、PM2 を入れたくなく、Node 付属の `cluster` を使う |
| オーケストレーションのレプリカ | 横に N 份の単プロセスを起こす：Compose の `scale`、K8s の `replicas`、クラウドのマネージドレプリカ。ベアメタルなら Nginx の後ろに複数ポート、または systemd の複数 unit |

ローカル開発は単プロセスのままで足ります。本番は上の表に従って切り替えます。スキャフォールドでプロジェクトを作るとき、`--cluster=pm2` は PM2 の設定と Dockerfile を生成し、`--cluster=cluster-listen` は入口を変えます。既定は単プロセスです。

## オーケストレーションのレプリカと pm2-runtime が共有する入口

オーケストレーションのレプリカまたは `pm2-runtime` を選んだときは、`src/web.ts` を普通の単プロセス listen のままにします。イメージの `CMD`、systemd の `ExecStart`、Nginx の後ろの各 Node は、この入口を指せば足ります。`pm2-runtime` もこの入口を動かします。違うのは、PM2 がコンテナの中で複数份 fork する点だけです。`clusterListen` を選んだときは後ろの節を使い、この裸の `listen` と混ぜないでください。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.http({ keepAliveTimeout: 65_000 }).listen(process.env.PORT || 3000);
```

手前に Nginx があるときは、Node のキープアライブをリバースプロキシより少し長くすることがよくあります。[Web アプリ入口](/ja/web/) を見てください。オーケストレーションやプロセス管理器が `SIGTERM` を送ると、アプリは接続を排出します。[shutdown](/ja/web/#shutdown) を見てください。`pm2-runtime` とオーケストレーションが起こす各インスタンスは、この単プロセス入口です。`clusterListen` でもう一層包む必要はありません。

`proxyIP` は正しく合わせます。手前にリバースプロキシが一層あると、限流キーや監査ログは、そうしないとクライアントではなくプロキシのアドレスを見ます。[proxyIP](/ja/web/#proxyip) を見てください。

## コンテナで pm2-runtime を使って複数プロセスを起動する

[PM2](https://pm2.keymetrics.io/) は Node のプロセス管理器です。コンテナではそのフォアグラウンドモード [`pm2-runtime`](https://pm2.keymetrics.io/docs/usage/docker-pm2-nodejs/) を使います。PID 1 として向き、`SIGTERM` を受けられ、コンテナのライフサイクルに合わせます。クラスタモードは [Cluster Mode](https://pm2.keymetrics.io/docs/usage/cluster-mode/) を見てください。

この道を選ぶとき：すでにコンテナ化していて、一つのコンテナの中で Node を複数本動かしたい。業務の入口は、前節の単プロセス `listen` のままです。インスタンス数は `ecosystem.config.mjs` に書きます。

**プロジェクトルート**で PM2 を入れます（パッケージに `pm2-runtime` が含まれます）。

```bash
pnpm add pm2
```

プロジェクトルートに `ecosystem.config.mjs` を新規作成します。スキャフォールドの `--cluster=pm2` なら、このファイルはだいたい既にあるので、対照して直せば足ります。

```javascript
// ecosystem.config.mjs
export const apps = [
  {
    name: 'api',
    script: 'src/web.js',
    instances: 'max', // [!code highlight]
    exec_mode: 'cluster',
    node_args: '--config-file=node.config.json --env-file-if-exists=.env',
  },
];
```

`script` は**ビルド後の**入口を指します。スキャフォールドの TypeScript プロジェクトでは、ビルド後によく `src/web.js` です。成果物のパスが違うときは、実際のファイルに合わせて変えます。`instances: 'max'` はだいたい CPU のコア数です。具体的な数字（たとえば `4`）のほうが制御しやすいです。`exec_mode: 'cluster'` にして初めて、`instances` に従って複数份 fork し、ポートを共有します。

Dockerfile がまだなければ、先に既存の単プロセスイメージを動かします。そのあと `node src/web.js` は書かず、`pm2-runtime` をフォアグラウンドプロセスにします。

```dockerfile
# Dockerfile
CMD ["./node_modules/.bin/pm2-runtime", "ecosystem.config.mjs"]
```

ローカル開発は引き続き `pnpm start` または `node --import tsx/esm --watch src/web.ts` で、単プロセスのままです。本番はイメージの中の `pm2-runtime` を使います。ホストでさらに `pm2 start` しないでください。コンテナがすでに PID 1 として動いています。

ビルドして起動したあと、コンテナのログに複数の listen が出るか見て、curl で API を叩きます。

```bash
docker build -t aomex-api .
docker run --rm -p 3000:3000 aomex-api
```

別の端末で：

```bash
curl -s http://localhost:3000/hello
```

単プロセスのときに見た JSON が、引き続き返るはずです。`CMD` を間違えた、または `script` が存在しないファイルを指していると、コンテナはすぐ終了し、ログに入口が見つからないことが出ます。

この道を選んだら、`clusterListen` を重ねず、同じサービスにオーケストレーションのレプリカ（`compose --scale`、K8s の複数レプリカ）も足さないでください。重ねるとプロセス数が掛け算になります。

## clusterListen

PM2 を入れたくなく、オーケストレーションや systemd の複数レプリカも使わず、一台のマシンで Node 付属の [cluster](https://nodejs.org/api/cluster.html) を使いたいときは、`@aomex/web` の `clusterListen` を使います。主プロセス（primary）は fork と、ワーカーがシグナルを受けることだけを担当します。本当の `listen` はワーカー（worker）の中だけで走ります。`WebApp.listen` 自体は変えなくてよく、worker の中では元のシャットダウン経路のままです。

App の作成と `listen` を `listen` コールバックへ入れ、主プロセスが業務の初期化を空回りしないようにします。各 worker は `WebApp` の `exit` を監視し、自分で `process.exit(code)` する必要があります。

`src/web.ts` を開き、元の `app.listen(...)` を次に差し替えます。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web'; // [!code --]
import { clusterListen, routers, WebApp } from '@aomex/web'; // [!code ++]
import { logger } from '@/services/logger.service';

const app = new WebApp({ // [!code --]
  logger, // [!code --]
  language: { mode: 'fixed', language: 'ja-JP' }, // [!code --]
  proxyIP: { mode: 'detect' }, // [!code --]
  mount: [routers('./src/routers')], // [!code --]
}); // [!code --]
app.listen(3000); // [!code --]

clusterListen({ // [!code ++]
  workers: 'max', // [!code ++]
  listen: async () => { // [!code ++]
    const app = new WebApp({ // [!code ++]
      logger, // [!code ++]
      language: { mode: 'fixed', language: 'ja-JP' }, // [!code ++]
      proxyIP: { mode: 'detect' }, // [!code ++]
      mount: [routers('./src/routers')], // [!code ++]
    }); // [!code ++]
    app.on('exit', (code) => { // [!code ++]
      process.exit(code); // [!code ++]
    }); // [!code ++]
    app.http({ keepAliveTimeout: 65_000 }).listen(process.env.PORT || 3000); // [!code ++]
  }, // [!code ++]
}); // [!code ++]
```

`workers: 'max'` は、このマシンで使えるコア数を使います。先に上限を付け、たとえば `4` と書くこともできます。プロジェクトルートで起動したあと、端末に複数のプロセスが見えるはずです（`ps` で Node を見られます）。ブラウザまたは curl で元のアドレスへアクセスすると、応答は単プロセスのときと同じはずです。

主プロセスが `SIGINT` / `SIGTERM` を受けると、各 worker を切断し、終了を待ち（タイムアウトすると強制終了）、それから自分も終了します。

既定では、worker が**予期せず終了すると再び fork** します（`respawn: true`）。ローカルで「一つ落ちたら止める」デバッグ、または本番で再起動回数を制限したいときは、同じ設定に方針を書きます。`onListening` / `onExit` は主プロセスでだけ走り、ログを出すのに便利です。

```typescript
clusterListen({
  workers: 4, // [!code focus:13]
  respawn: true,
  respawnDelay: 2_000,
  maxRespawns: 10,
  shutdownTimeout: 10_000,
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
      language: { mode: 'fixed', language: 'ja-JP' },
      proxyIP: { mode: 'detect' },
      mount: [routers('./src/routers')],
    });
    app.on('exit', (code) => {
      process.exit(code);
    });
    app.http({ keepAliveTimeout: 65_000 }).listen(process.env.PORT || 3000);
  },
});
```

自動で起こしたくないときは `respawn: false` と書きます。能動的なシャットダウンや切断による終了は、**再び起こしません**。予期せず落ちたときだけ、上の方針で起こします。

| オプション | 何をするか | 既定 |
| --- | --- | --- |
| `workers` | 数、または `'max'` | 必須 |
| `listen` | worker の中だけで呼ぶ：App を作り `listen` する | 必須 |
| `respawn` | worker が予期せず終了したあと、再び fork するか | `true` |
| `respawnDelay` | 再び fork する前に待つミリ秒 | `1000` |
| `maxRespawns` | 予期せぬ再起動回数の上限。超えると主プロセスがコード `1` で終了 | 制限なし |
| `shutdownTimeout` | シャットダウンを何ミリ秒待つか。超えると強制終了。単位はミリ秒 | `5000` |
| `onListening` / `onExit` | 主プロセスで worker の listen / 終了を観察する | 書かなければこれらのログは出ない |

`shutdownTimeout` は、WebApp の `shutdown.timeout`（既定 5 秒）以上がよいです。短すぎると、遅いリクエストが排出される前に強制終了されます。

すでに `pm2-runtime` またはオーケストレーションのレプリカ（リバースプロキシの複数インスタンス、systemd の複数 unit、Docker、クラウドのマネージド、K8s、PaaS）を選んでいるときは、`clusterListen` を重ねないでください。

## オーケストレーションで単プロセスを複数起動する

オーケストレーションのレプリカとは、外側で N 份の**入れ子にしない** Node を起こし、各インスタンスが普通の単プロセス `listen` である、という意味です。スケールとローリング公開は外側に任せます。リポジトリの入口で `clusterListen` や `pm2-runtime` を動かさないでください。

レプリカの手前には、ふつうリバースプロキシが一層あり、トラフィックを分けます。リバースプロキシが Node に対して**立つ位置が違う**と、バックエンドアドレスの書き方も違います。位置を写し間違えると、つながらないか、いつも一台だけに当たります。

| リバースプロキシの位置 | 各レプリカへのつなぎ方 |
| --- | --- |
| 同機のベアメタル / systemd の複数ポート | upstream に `127.0.0.1:3001`、`3002`… を手書きする |
| マシンをまたぐ / 複数の仮想マシン | upstream に各機の `IP:PORT` を書く |
| Compose / Swarm の同一ネットワーク | 一行の `server web:3000;`。Docker DNS が複数レプリカを解決する |
| ホストの Nginx → コンテナ内の Node | できれば Nginx も同じ Docker ネットワークへ入れる。ホストに残す必要があるときは、各コンテナへ違うホストポートをマップし、upstream に手書きする |
| Kubernetes | Ingress（またはクラウドのロードバランサ）→ Service → Pod。Pod の IP を手書きしない |

どれでも、WebApp は [proxyIP](/ja/web/#proxyip) を正しく合わせます。Caddy、HAProxy、Traefik に替えても同じです。位置が、IP を書くか、サービス名を書くか、Service に任せるかを決めます。

### 同機：Nginx がポートで振り分ける

[Nginx](https://nginx.org/en/docs/) はよくあるリバースプロキシとロードバランサです。同じマシンで複数の Node を起こし、それぞれ違うポートで listen するときは、[upstream](https://nginx.org/en/docs/http/ngx_http_upstream_module.html) でリクエストを分けます。

先に三份のプロセスを起こし、ポートはそれぞれ 3001、3002、3003 にします。systemd の書き方は次の小節です。一時的なデバッグなら、三つの端末を開き、それぞれ `PORT=3001` などを設定して入口を起動しても構いません。

それから Nginx の設定を書きます（パスはディストリビューションによる。よくあるのは `/etc/nginx/conf.d/aomex.conf`）。

```nginx
upstream aomex {
  least_conn; # [!code highlight]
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

変えたあと、検査して reload します。

```bash
nginx -t
nginx -s reload
```

`nginx -t` は syntax is ok と出すはずです。そのあと `http://このマシン/`（または設定したドメイン）へリクエストすると、後ろの Node に届くはずです。upstream にどれかの台を書き漏らす、または Node が対応ポートで listen していないと、たまに 502 が出ます。マシンをまたぐときは `127.0.0.1` を各機の内部 IP に替え、`location` の段は変えなくて構いません。

WebApp の手前に Nginx があるときは、`proxyIP` を転送ヘッダを読むようにし、`X-Forwarded-For` を付けます。さもないと、ログの IP が `127.0.0.1` になります。

### systemd の複数 unit

[systemd](https://www.freedesktop.org/software/systemd/man/systemd.service.html) は、Linux 上の起動時自動起動とサービスを管理します。同機の複数プロセスでよくある着地は、各インスタンスに一つの `PORT` を付け、手前には前節の Nginx を載せる、です。

`/etc/systemd/system/aomex@.service` を新規作成します（`%i` は起動時に書いたポートになります）。

```ini
[Unit]
Description=aomex web %i
After=network.target

[Service]
WorkingDirectory=/opt/aomex
Environment=PORT=%i # [!code highlight]
ExecStart=/usr/bin/node /opt/aomex/dist/main.js
Restart=on-failure
KillSignal=SIGTERM
TimeoutStopSec=15

[Install]
WantedBy=multi-user.target
```

`ExecStart` は実際の入口に合わせて変えます。`TimeoutStopSec` は、アプリの `shutdown.timeout` を覆う必要があります。ここでは `clusterListen` や `pm2-runtime` を重ね**ない**でください。

三份を有効にします。

```bash
systemctl daemon-reload
systemctl enable --now aomex@3001 aomex@3002 aomex@3003
```

`systemctl status aomex@3001` は active と出すはずです。三份がすべて起きてから、Nginx が三台へトラフィックを分けられます。スケールは、もう一つの unit を起こし、upstream を変えることです。

### Compose 同一スタック：サービス名一行

[Docker Compose](https://docs.docker.com/compose/) は、一份のファイルで複数のコンテナを記述します。イメージの中は引き続き**一つのプロセス、一つの `app.listen`** で、レプリカ数は Compose または [Swarm](https://docs.docker.com/engine/swarm/) に任せます。Nginx と `web` が同じ compose ネットワークにいるときは、外へ出すのは 80/443 だけで、リバースプロキシはサービス名を書きます。Docker は同名サービスの複数レプリカを解決するので、`3001` / `3002` を手書きする必要はありません。

プロジェクトルートの `compose.yaml` は次のように書けます。

```yaml
# compose.yaml
services:
  web:
    build: .
    environment:
      PORT: '3000'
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

`web` はポートを外へ `publish` せず、compose ネットワークにだけ入れます。

`deploy` は Swarm の意味です。`docker stack deploy` にして初めて、ファイルどおり複数レプリカを起こします。普通の `docker compose up` は、よく `deploy` を無視します。このマシンに Swarm がなく、一時的にレプリカを試したいとき：

```bash
docker compose up --scale web=3 -d
# Swarm があるとき：
# docker stack deploy -c compose.yaml aomex
```

プロジェクトルートの `nginx.conf`（コンテナ内の Nginx 用）：

```nginx
events {}

http {
  upstream aomex {
    server web:3000;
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

ブラウザで `http://localhost/` を開くと、アプリの応答が見えるはずです。`docker compose ps` では `web` に 3 つのコンテナがあるはずです。

オープンソースの Nginx は、既定で**起動 / reload のとき**にホスト名を解決してキャッシュします。レプリカがすでに起きてから Nginx を起こす（`depends_on: web`）ときは、上の設定でラウンドロビンできます。あとでさらに `scale` してレプリカを増減したら、`nginx -s reload`（または Nginx コンテナの再起動）で再解決する必要があります。reload しないと、バックエンド一覧は古いままです。

スケールしたあと reload しなくても追従してほしいなら、Docker 付属の DNS（`resolver 127.0.0.11`）と変数形式の `proxy_pass` を使います。多くの同一スタック配置は、upstream + スケール後の reload で足ります。Traefik、Caddy など Docker の発見を持つゲートウェイは、スケール時に手で reload しなくてよいことが多いです。

### ホストの Nginx からコンテナ内の Node へつなぐ

Nginx がホストに入り、Node がコンテナで動いているとき、ホストは既定では compose のサービス名 `web` に入れません。より手間が少ないのは、Nginx を同じスタックへ入れることです（前の小節）。ホスト上の Nginx を使わなければならないときは：

1. 各コンテナへ**違うホストポート**をマップし（たとえば `3001:3000`、`3002:3000`）、upstream に `127.0.0.1:3001` を書きます。これは「同機でポートを手書きする」と同じやり方です。
2. 一行の `ports: ["3000:3000"]` のあと `--scale web=3` すれば、普通の Compose で自動的に三份の区別できるホストポートになる、とは期待しないでください。

ホストの Nginx を、アプリがいる Docker ネットワークへ入れれば、`server web:3000` に戻すこともでき、同一スタックと同等です。

### Kubernetes：Ingress を Service へ向ける

[Kubernetes](https://kubernetes.io/) は [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) で N 個の Pod を維持します。Pod の中は引き続き単プロセスです。トラフィックの経路は Ingress（またはクラウドのロードバランサ）→ [Service](https://kubernetes.io/docs/concepts/services-networking/service/) → Pod です。Ingress には Service 名だけを書き、Pod の IP を設定へ書かないでください。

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

`your-registry/aomex-web:latest` を、あなたのイメージに替えます。適用したあと：

```bash
kubectl get pods -l app=aomex-web
```

3 つの Running が見えるはずです。プローブと `terminationGracePeriodSeconds` は、アプリの `shutdown.timeout` より大きい（または少なくとも覆う）必要があります。さもないと、オーケストレーションが先に強制終了します。[HPA](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) は CPU または独自メトリクスで `replicas` を増減し、アプリコードと Ingress のバックエンド名は変えなくて構いません。

Ingress の `ingressClassName` は、クラスタの実際のコントローラに合わせて変えます。Ingress がないときは、先に `kubectl port-forward` または LoadBalancer 型の Service で確認できます。

マネージドのコンテナサービス（ECS / Fargate、Cloud Run、Azure Container Apps、Alibaba Cloud ACK / SAE など）は、レプリカ、ローリング、プローブ、入口のロードバランサをコンソールへ収めます。あなたは引き続き**単プロセスのイメージ**を渡し、スケールと対外入口はプラットフォームに任せます。Nomad などのスケジューラも、「タスクのレプリカ × 単プロセス」という同じモデルです。

オーケストレーションのレプリカを選んだら、イメージの入口で `clusterListen` や `pm2-runtime` を動かさないでください。シャットダウンは `SIGTERM` と [グレースフルシャットダウン](/ja/web/#shutdown) に合わせます。

## PaaS はインスタンス数で広げる

Fly.io Machines、Render、Heroku などは「インスタンス数」で広げ、これもオーケストレーションのレプリカです。プラットフォームが複数份のプロセスを起こし、トラフィックを分けます。リポジトリの入口は単プロセスの `listen` のままにし、プラットフォームのドキュメントにある scale / instances の設定で数を変えれば足ります。`pm2-runtime` や `clusterListen` を重ねないでください。

レート制限とキャッシュを共有ストレージへ替える細部は、[レート制限](/ja/web/security/rate-limit)、[キャッシュ](/ja/core/cache) を見てください。`listen` / `shutdown` / `proxyIP` は [Web アプリ入口](/ja/web/) を見てください。
