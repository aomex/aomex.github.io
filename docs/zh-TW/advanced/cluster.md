---
outline: deep
---

# 多程序與擴容

單程序吃不滿多核、或想扛更高 QPS 時，會用到「多份 Node」。擴法只有三種，**三選一**——疊著用會把程序數乘起來（例如容器裡 `pm2-runtime` 再套 `clusterListen`，或對已跑 PM2 cluster 的服務再開 K8s `replicas`）：

| 選哪條                   | 誰在 fork / 起副本                                                                 | 應用入口                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **`pm2-runtime`**        | 容器內 PM2 按 `instances` fork                                                     | 普通單程序 `listen`（映象 `CMD` 走 `pm2-runtime`）                                     |
| **`clusterListen`**      | 應用裡 Node 自帶 `cluster`                                                         | 入口改成 `clusterListen({ listen })`，**不要**再套程序管理器                           |
| **replicas**（編排副本） | Compose / K8s / 雲託管 / PaaS / 反代多 upstream / systemd 多 unit… 起 N 份獨立程序 | 每份都是普通單程序 `listen`；映象 / unit **不要**再跑 `pm2-runtime` 或 `clusterListen` |

先認清兩層分工：

| 層                    | 幹什麼                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| **程序 / 副本誰來管** | 上面三選一里選中的那一方：起幾份、掛了拉起、滾動釋出                                                      |
| **應用入口寫什麼**    | 選了 replicas 或 `pm2-runtime`：**一份程序裡只 `app.listen` 一次**；只有選 `clusterListen` 才改入口包一層 |

記憶體限流、memory 快取、程序內 Map **不會**跨程序共享——多副本時計數與 session 要換 Redis 等外接儲存，見 [限流](/zh-TW/web/security/rate-limit) · [快取](/zh-TW/core/cache)。

## 怎麼選

| 方式                        | 適合什麼                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **`pm2-runtime`（容器內）** | 已容器化，想要**單容器多程序**（cluster）；作 PID 1 前臺跑                                                                            |
| **`clusterListen`**         | 單機 / VM，用 Node 自帶 `cluster`，不另裝程序管理器                                                                                   |
| **replicas**                | 橫向起 N 份單程序：Compose `scale` / Swarm、K8s `replicas` / HPA、雲託管副本、PaaS 例項數；裸機則是反代多 upstream 或 systemd 多 unit |

下面按場景展開。replicas 各形態共用同一原則（入口單程序、擴縮交給外面），雲廠商控制台點「副本 / instances」的不再逐家複述命令。

## 單程序入口（replicas 與 pm2-runtime 共用）

選了 **replicas** 或 **`pm2-runtime`** 時，入口檔案都是普通單程序 listen。映象 `CMD`、systemd `ExecStart`、反代後面的每個 Node 都指向這份即可（`pm2-runtime` 仍跑這份入口，只是由 PM2 在容器裡 fork 多份；選了 `clusterListen` 則改用下一節寫法，不要混用這份裸 `listen`）：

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

關停對接 [優雅關停](/zh-TW/web/#shutdown)：編排或程序管理器發 `SIGTERM`，應用排空連線後觸發 `exit`；入口裡要自己 `process.exit(code)`。

## pm2-runtime（容器內）

三選一里選了這條：已容器化、又想**一個容器裡**跑多份 Node（吃滿多核）時，用 **`pm2-runtime`**：它適合當前臺 PID 1（接 `SIGTERM`、跟容器生命週期走）。業務入口仍是上面的單程序 `listen`；例項數寫在 `ecosystem.config.mjs`。腳手架 `--cluster=pm2` 會生成這份配置與 Dockerfile `CMD`。

```js
// ecosystem.config.mjs
export const apps = [
  {
    name: 'api',
    script: 'src/web.js',
    instances: 'max', // 或具体数字，如 4
    exec_mode: 'cluster',
    node_args: '--config-file=node.config.json --env-file-if-exists=.env',
  },
];
```

```dockerfile
# Dockerfile：容器内作 PID 1；勿在宿主机再 pm2 start
CMD ["./node_modules/.bin/pm2-runtime", "ecosystem.config.mjs"]
```

依賴裝 `pm2`（提供 `pm2-runtime`）。`instances: 'max'` 大致按 CPU；寫成數字更可控。選了這條就**不要**再疊 `clusterListen`，也**不要**對同一服務再開 replicas（`compose --scale` / K8s 多副本）——三選一，疊了程序數會乘起來。本地開發仍可單程序 `node src/web.ts`；生產走映象裡的 `pm2-runtime`。

## clusterListen

三選一里選了這條：不想裝 `pm2-runtime`、也不用編排 / systemd 多副本，又要在一臺機器上用 Node 自帶 `cluster` 時，用 `@aomex/web` 的 `clusterListen`：primary 只負責 `fork` / 收訊號，**真正 `listen` 只在 worker 裡跑**。不改 `WebApp.listen` 本身，worker 裡仍走原來的關停鏈路。

把建 App、`listen` 放進 `listen` 回撥，避免 primary 白跑一遍業務初始化。**每個 worker** 須監聽 `WebApp` 的 `exit` 並自行 `process.exit(code)`（框架不自動退出程序）：

```typescript
import { clusterListen, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

clusterListen({
  // [!code focus:18]
  workers: 'max', // 或具体数字，如 4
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

`workers: 'max'` 用 `os.availableParallelism()`；也可以寫成 `Math.min(4, availableParallelism())` 先封頂。primary 收到 `SIGINT` / `SIGTERM` 時會 `disconnect` 各 worker，等它們退出（超時 `SIGKILL`），再 `process.exit`。

預設 worker **意外退出會再 fork**（`respawn: true`）。本地除錯「掛一個就停」或生產要限制拉起次數時，把策略寫進同一份配置；`onListening` / `onExit` 只在 **primary** 上跑，方便打日誌：

```typescript
clusterListen({
  // [!code focus:14]
  workers: 4,
  respawn: true,
  respawnDelay: 2_000, // 再 fork 前等多少毫秒；默认 1000
  maxRespawns: 10, // 意外拉起次数上限；超限 primary 以码 1 退出。不设则不限制
  shutdownTimeout: 10_000, // 关机等多久再强杀；默认 5000，宜 ≥ WebApp shutdown.timeout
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

完全不要自動拉起時：`respawn: false`。主動關機、`disconnect` 導致的退出**不會** respawn；只有意外掛掉才按上面的策略拉起。

| 選項                     | 幹什麼                                       | 預設     |
| ------------------------ | -------------------------------------------- | -------- |
| `workers`                | 數量，或 `'max'`                             | （必填） |
| `listen`                 | **僅 worker** 裡呼叫：建 App 並 `listen`     | （必填） |
| `respawn`                | worker 意外退出後是否再 `fork`               | `true`   |
| `respawnDelay`           | 再 fork 前等多少毫秒                         | `1000`   |
| `maxRespawns`            | 意外拉起次數上限；超限 primary 以碼 `1` 關機 | 不限制   |
| `shutdownTimeout`        | 關機等多久，超時強殺                         | `5000`   |
| `onListening` / `onExit` | primary 上觀察 worker 監聽 / 退出            | —        |

::: warning
三選一：已經選了 `pm2-runtime` 或 replicas（反代多例項、systemd 多 unit、Docker / 雲託管 / K8s / PaaS）時，**不要再**套 `clusterListen`。
:::

## Nginx 放哪、怎麼連（replicas）

選了 **replicas**，副本前面通常還有一層反代（Nginx / Caddy / HAProxy…）把流量分出去。反代相對 Node **站的位置不同**，upstream / 後端地址寫法就不一樣——抄錯位置會連不上，或永遠只打到一臺。

先對照再往下抄：

| Nginx（反代）在哪                    | 怎麼連到各副本                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **同機**裸機 / systemd 多埠        | upstream 手寫 `127.0.0.1:3001`、`3002`…                                                                                                         |
| **跨機** / 多 VM                     | upstream 寫各機 `IP:PORT`                                                                                                                       |
| **Compose / Swarm 同棧**             | 一條 `server web:3000;`，Docker DNS 解析出多副本 IP                                                                                             |
| **宿主機** Nginx → **容器**裡的 Node | 優先把 Nginx 也放進同一 Docker 網路（同上一條）；硬要宿主機包，就給每個容器對映不同宿主機埠再手寫進 upstream（和 `--scale` 不合拍，不如同棧） |
| **Kubernetes**                       | Ingress（或雲 LB）→ **Service** → Pod；**不要**手寫 Pod IP                                                                                      |

不論哪種，WebApp 都要配準 [proxyIP](/zh-TW/web/)，否則限流鍵、審計日誌會看到代理地址而不是客戶端。Caddy / HAProxy / Traefik 換皮同理：位置決定「填 IP、填服務名、還是交給 Service」。

### 同機：手寫埠

裸機或 systemd 多 unit：每個 Node 一個 `PORT`，Nginx 與它們同機時，upstream 列出本機埠即可。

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

擴容 = 多起幾個程序並改 upstream；健康檢查、連線排空由代理或釋出指令碼負責。跨機時把 `127.0.0.1` 換成各機內網 IP，`location` 段不用改。

systemd 多 unit 是同機寫法的常見落地（開機自啟、journal 日誌），每個例項一個 `PORT`，前面仍掛上面這份 Nginx：

```ini
# /etc/systemd/system/aomex@.service 片段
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

`TimeoutStopSec` 要蓋住應用 `shutdown.timeout`。`ExecStart` 裡**不要**再套 `clusterListen` 或 `pm2-runtime`。

### Compose 同棧：一條服務名

映象裡仍是**一個程序一個 `app.listen`**，副本數交給 Compose / Swarm。Nginx 與 `web` **同一 compose 網路**時，只暴露 80/443，反代寫服務名——Docker DNS 會對**同名服務的多個副本**做解析，**不必**手寫 `3001`/`3002`/`3003`。

```yaml
# compose.yaml
services:
  web:
    build: .
    environment:
      PORT: '3000'
    # 不对外 publish；只进 compose 网络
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
# 本机无 Swarm、临时试副本：
# docker compose up --scale web=3 -d
```

`deploy` 是 Swarm 語義：`docker stack deploy`（或相容工具）才按檔案起多副本。普通 `docker compose up` **常會忽略** `deploy`，可用 `--scale web=3` 臨時指定。

```nginx
# nginx.conf（与 web 同网络）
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

開源 Nginx 預設在**啟動 / reload 時**解析主機名並快取。副本已經起來再啟 Nginx（`depends_on: web`）時，上面就能輪詢。之後若又 `scale` 加減副本，需要 **`nginx -s reload`**（或重啟 Nginx 容器）讓它重新解析；不 reload 的話 peer 列表仍是舊的。

若希望擴縮後**不 reload**也能跟上，再用 Docker DNS（`resolver 127.0.0.11`）+ 變數形式的 `proxy_pass`（`set $upstream web; proxy_pass http://$upstream:3000;`），按 `valid` 週期重新解析。多數同棧部署用 upstream + 擴縮後 reload 就夠。

Traefik / Caddy 等帶 Docker provider 的閘道器可以按標籤發現副本，擴縮時往往不用手 reload。

### 宿主機 Nginx → 容器 Node

Nginx 裝在宿主機、Node 跑在容器裡時，宿主機預設**進不了** compose 服務名 `web`。更省事的做法仍是把 Nginx 放進同棧（上一小節）。若必須用宿主機包：

1. 給每個容器對映**不同的宿主機埠**（例如 `3001:3000`、`3002:3000`），upstream 再寫 `127.0.0.1:3001`…——和「同機手寫埠」同一套路。
2. 不要指望一條 `ports: ["3000:3000"]` 再 `--scale web=3` 在普通 Compose 下自動變成三份可區分的宿主機埠； Swarm 的 ingress 釋出另當別論，配置也更繞。

把宿主機 Nginx 用 `docker network connect` 掛進應用網路後，也可以改回 `server web:3000`，等價於同棧。

### Kubernetes：Ingress → Service

同屬 replicas：Pod 內單程序，副本數交給 Deployment。流量路徑是 **Ingress（或雲 LB）→ Service → Endpoints（Pod）**；你在 Ingress 裡只填 Service 名，**不要**把 Pod IP 寫進 Nginx。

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
# 使用 ingress-nginx 时：后端只写 Service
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

探針、`terminationGracePeriodSeconds` 要大於（或至少覆蓋）應用 `shutdown.timeout`，否則編排會先強殺。HPA 按 CPU / 自定義指標加減 `replicas`，應用程式碼與 Ingress 後端名都不用改。

託管容器服務（AWS ECS/Fargate、Google Cloud Run、Azure Container Apps、阿里雲 ACK/SAE 等）把「副本、滾動、探針、入口 LB」收進控制台或 Terraform：你仍交付**單程序映象**，擴縮與對外入口交給平臺。HashiCorp Nomad 等排程器也是「job 副本 × 單程序任務」同一模型。

選了 replicas，映象入口就**不要**再跑 `clusterListen` 或 `pm2-runtime`（那是另兩條路）。關停對接 `SIGTERM` 與 [優雅關停](/zh-TW/web/#shutdown)。

## PaaS 橫向擴充套件

同屬 **replicas**：Fly.io Machines、Render services、Heroku dynos 等按「例項數」擴。平臺替你起多份程序並做流量分發；倉庫入口保持單程序 `listen`，用平臺文件裡的 scale / instances 配置調數量即可，不必再疊 `pm2-runtime` 或 `clusterListen`。

## 下一步

- [應用入口](/zh-TW/web/)：`listen` / `shutdown` / proxyIP
- [限流](/zh-TW/web/security/rate-limit)：多副本換共享 store
- [快取](/zh-TW/core/cache)：session 與 Redis 介面卡
