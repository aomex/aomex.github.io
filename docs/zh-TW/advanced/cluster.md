---
outline: deep
---

# 多程序與擴容

一臺機器上的 Node 預設只跑**一個程序**，通常只吃得滿一顆 CPU 核。介面變多、核也用不完時，就要同時跑好幾份 Node。擴法只有三種，**只選其中一種**。疊著用會把程序數乘起來：例如容器裡已經用 `pm2-runtime` 起了 4 個程序，外面再 `--scale` 3 份容器，實際就是 12 個程序，埠、記憶體、資料庫連線都會亂。

第一次擴容，先確認你現在的入口是普通的 `app.listen(...)`，服務能單程序跑通。入口寫法見 [Web 應用入口](/zh-TW/web/)。然後按下表選一條路，把本頁對應小節做完。

| 你選哪條 | 誰來起多份程序 | 應用入口寫什麼 |
| --- | --- | --- |
| [`pm2-runtime`](#在容器裡用-pm2-runtime-起多程序) | 容器裡的 [PM2](https://pm2.keymetrics.io/) 按配置 fork | 仍是單程序 `listen`；映象 `CMD` 改走 `pm2-runtime` |
| [`clusterListen`](#clusterlisten) | 應用裡 Node 自帶的 [cluster](https://nodejs.org/api/cluster.html) | 入口改成 `clusterListen({ listen })`，外面不要再套程序管理器 |
| [編排副本](#用編排起多份單程序) | [Docker Compose](https://docs.docker.com/compose/)、[Kubernetes](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)、雲託管、前面的 [Nginx](https://nginx.org/en/docs/) | 每份都是普通單程序 `listen`；映象裡不要再跑 `pm2-runtime` 或 `clusterListen` |

兩層分工先分清：

- **程序 / 副本誰來管**：起幾份、掛了拉起、滾動釋出，交給你選中的那一方。
- **應用入口寫什麼**：選了編排副本或 `pm2-runtime` 時，一份程序裡只 `app.listen` 一次；只有選 `clusterListen` 才改入口包一層。

記憶體限流、memory 快取、程序內 Map **不會**跨程序共享。多份程序時，計數和 session 要換 Redis 等外接儲存，見 [限流](/zh-TW/web/security/rate-limit)、[快取](/zh-TW/core/cache)。

## 先選路

| 方式 | 適合什麼 |
| --- | --- |
| `pm2-runtime`（容器內） | 已經用 [Docker](https://docs.docker.com/) 打包，又想**一個容器裡**跑多份 Node，吃滿這臺機器的核 |
| `clusterListen` | 單機或虛擬機器，不想再裝 PM2，用 Node 自帶 `cluster` |
| 編排副本 | 橫向起 N 份單程序：Compose `scale`、K8s `replicas`、雲託管副本；裸機則是 Nginx 後面掛多個埠，或 systemd 多個 unit |

本地開發繼續單程序即可。生產再按上表換。腳手架建立專案時，`--cluster=pm2` 會生成 PM2 配置和 Dockerfile；`--cluster=cluster-listen` 會改入口。預設是單程序。

## 編排副本和 pm2-runtime 共用的入口

選了編排副本或 `pm2-runtime` 時，`src/web.ts` 保持普通單程序 listen。映象 `CMD`、systemd 的 `ExecStart`、Nginx 後面的每個 Node，都指向這份即可。`pm2-runtime` 也跑這份入口，只是由 PM2 在容器裡 fork 多份。選了 `clusterListen` 則改用後面那一節，不要和這份裸 `listen` 混用。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.http({ keepAliveTimeout: 65_000 }).listen(process.env.PORT || 3000);
```

前面有 Nginx 時，常把 Node 的保活略大於反代，見 [Web 應用入口](/zh-TW/web/)。編排或程序管理器發 `SIGTERM` 時，應用會排空連線，見 [shutdown](/zh-TW/web/#shutdown)。`pm2-runtime` 和編排拉起的每一份都是這個單程序入口，不必再包一層 `clusterListen`。

`proxyIP` 要配準。前面有一層反代時，限流鍵、審計日誌否則會看到代理地址而不是客戶端，見 [proxyIP](/zh-TW/web/#proxyip)。

## 在容器裡用 pm2-runtime 起多程序

[PM2](https://pm2.keymetrics.io/) 是 Node 的程序管理器。容器裡用它的前臺模式 [`pm2-runtime`](https://pm2.keymetrics.io/docs/usage/docker-pm2-nodejs/)：它適合當 PID 1，能接 `SIGTERM`，跟容器生命週期走。叢集模式見 [Cluster Mode](https://pm2.keymetrics.io/docs/usage/cluster-mode/)。

什麼時候走這條：已經容器化，又想一個容器裡跑多份 Node。業務入口仍是上一節的單程序 `listen`。例項數寫在 `ecosystem.config.mjs`。

在**專案根目錄**安裝 PM2（包裡帶 `pm2-runtime`）：

```bash
pnpm add pm2
```

專案根目錄新建 `ecosystem.config.mjs`。若你用腳手架 `--cluster=pm2`，這份檔案通常已經有了，對照改即可：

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

`script` 指向**構建後的**入口。腳手架 TypeScript 專案構建後常見是 `src/web.js`；你的產物路徑不同時，按實際檔案改。`instances: 'max'` 大致按 CPU 核數；寫成具體數字（例如 `4`）更好控。`exec_mode: 'cluster'` 才會按 `instances` fork 多份並共享埠。

若還沒有 Dockerfile，先把現有單程序映象跑通。然後不要再寫 `node src/web.js`，改成讓 `pm2-runtime` 當前臺程序：

```dockerfile
# Dockerfile
CMD ["./node_modules/.bin/pm2-runtime", "ecosystem.config.mjs"]
```

本地開發仍可用 `pnpm start` 或 `node --import tsx/esm --watch src/web.ts`，保持單程序。生產走映象裡的 `pm2-runtime`。不要在宿主機再執行 `pm2 start`：容器已經當 PID 1 在跑了。

構建並啟動後，看容器日誌裡是否出現多份監聽，再用 curl 打介面：

```bash
docker build -t aomex-api .
docker run --rm -p 3000:3000 aomex-api
```

另開終端：

```bash
curl -s http://localhost:3000/hello
```

應仍返回你單程序時看到的 JSON。`CMD` 寫錯、或 `script` 指到不存在的檔案時，容器會立刻退出，日誌裡能看到找不到入口。

選了這條就不要再套 `clusterListen`，也不要對同一服務再開編排副本（`compose --scale`、K8s 多副本）。疊了程序數會乘起來。

## clusterListen

不想裝 PM2、也不用編排或 systemd 多副本，又要在一臺機器上用 Node 自帶 [cluster](https://nodejs.org/api/cluster.html) 時，用 `@aomex/web` 的 `clusterListen`。主程序（primary）只負責 fork 和工作程序收訊號；真正 `listen` 只在工作程序（worker）裡跑。`WebApp.listen` 本身不用改，worker 裡仍走原來的關停鏈路。

把建 App、`listen` 放進 `listen` 回撥，避免主程序白跑一遍業務初始化。每個 worker 須監聽 `WebApp` 的 `exit` 並自行 `process.exit(code)`。

開啟 `src/web.ts`，把原來的 `app.listen(...)` 換成：

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web'; // [!code --]
import { clusterListen, routers, WebApp } from '@aomex/web'; // [!code ++]
import { logger } from '@/services/logger.service';

const app = new WebApp({ // [!code --]
  logger, // [!code --]
  language: { mode: 'fixed', language: 'zh-CN' }, // [!code --]
  proxyIP: { mode: 'detect' }, // [!code --]
  mount: [routers('./src/routers')], // [!code --]
}); // [!code --]
app.listen(3000); // [!code --]

clusterListen({ // [!code ++]
  workers: 'max', // [!code ++]
  listen: async () => { // [!code ++]
    const app = new WebApp({ // [!code ++]
      logger, // [!code ++]
      language: { mode: 'fixed', language: 'zh-CN' }, // [!code ++]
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

`workers: 'max'` 使用本機可用核數；也可以先封頂，例如寫成 `4`。在專案根目錄啟動後，終端裡應能看到多份程序（可用 `ps` 看 Node）。再用瀏覽器或 curl 訪問原來的地址，響應應和單程序時一樣。

主程序收到 `SIGINT` / `SIGTERM` 時，會讓各 worker 斷開，等它們退出（超時會強殺），再退出自己。

預設 worker **意外退出會再 fork**（`respawn: true`）。本地除錯「掛一個就停」，或生產要限制拉起次數時，把策略寫進同一份配置。`onListening` / `onExit` 只在主程序上跑，方便打日誌：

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
      language: { mode: 'fixed', language: 'zh-CN' },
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

完全不要自動拉起時寫 `respawn: false`。主動關機、斷開導致的退出**不會**再拉起；只有意外掛掉才按上面的策略拉起。

| 選項 | 幹什麼 | 預設 |
| --- | --- | --- |
| `workers` | 數量，或 `'max'` | 必填 |
| `listen` | 只在 worker 裡呼叫：建 App 並 `listen` | 必填 |
| `respawn` | worker 意外退出後是否再 fork | `true` |
| `respawnDelay` | 再 fork 前等多少毫秒 | `1000` |
| `maxRespawns` | 意外拉起次數上限；超限主程序以碼 `1` 退出 | 不限制 |
| `shutdownTimeout` | 關機等多久，超時強殺，單位毫秒 | `5000` |
| `onListening` / `onExit` | 主程序上觀察 worker 監聽 / 退出 | 不寫就不打這些日誌 |

`shutdownTimeout` 宜大於或等於 WebApp 的 `shutdown.timeout`（預設 5 秒）。寫得太短，慢請求還沒排空就被強殺。

已經選了 `pm2-runtime` 或編排副本（反代多例項、systemd 多 unit、Docker、雲託管、K8s、PaaS）時，不要再套 `clusterListen`。

## 用編排起多份單程序

編排副本的意思是：外面起 N 份**互不巢狀**的 Node，每份都是普通單程序 `listen`。擴縮、滾動釋出交給外面。你的倉庫入口不要再跑 `clusterListen` 或 `pm2-runtime`。

副本前面通常還有一層反代，把流量分出去。反代相對 Node **站的位置不同**，後端地址寫法就不一樣。抄錯位置會連不上，或永遠只打到一臺。

| 反代在哪 | 怎麼連到各副本 |
| --- | --- |
| 同機裸機 / systemd 多埠 | upstream 手寫 `127.0.0.1:3001`、`3002`… |
| 跨機 / 多臺虛擬機器 | upstream 寫各機 `IP:PORT` |
| Compose / Swarm 同一網路 | 一條 `server web:3000;`，Docker DNS 解析出多副本 |
| 宿主機 Nginx → 容器裡的 Node | 優先把 Nginx 也放進同一 Docker 網路；必須留在宿主機時，給每個容器對映不同宿主機埠再手寫進 upstream |
| Kubernetes | Ingress（或雲負載均衡）→ Service → Pod；不要手寫 Pod IP |

不論哪種，WebApp 都要配準 [proxyIP](/zh-TW/web/#proxyip)。Caddy、HAProxy、Traefik 換皮同理：位置決定填 IP、填服務名，還是交給 Service。

### 同機：Nginx 按埠分流

[Nginx](https://nginx.org/en/docs/) 是常見的反向代理和負載均衡。同一臺機器上起多個 Node、每個聽不同埠時，用 [upstream](https://nginx.org/en/docs/http/ngx_http_upstream_module.html) 把請求分出去。

先起三份程序，埠分別是 3001、3002、3003。systemd 的寫法見下一小節；臨時除錯也可以開三個終端，分別設 `PORT=3001` 再啟動入口。

然後寫 Nginx 配置（路徑因發行版而異，常見是 `/etc/nginx/conf.d/aomex.conf`）：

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

改完後檢查並重載：

```bash
nginx -t
nginx -s reload
```

`nginx -t` 應顯示 syntax is ok。再請求 `http://本機/`（或你配的域名），應打到後面的 Node。upstream 漏寫某一臺、或 Node 沒在對應埠聽著時，偶發 502。跨機時把 `127.0.0.1` 換成各機內網 IP，`location` 段不用改。

WebApp 前面有 Nginx 時，把 `proxyIP` 配成認轉發頭，並帶上 `X-Forwarded-For`，否則日誌裡的 IP 會變成 `127.0.0.1`。

### systemd 多 unit

[systemd](https://www.freedesktop.org/software/systemd/man/systemd.service.html) 管 Linux 上的開機自啟和服務。同機多程序的常見落地是：每個例項一個 `PORT`，前面仍掛上一節的 Nginx。

新建 `/etc/systemd/system/aomex@.service`（`%i` 會變成你啟動時寫的埠）：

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

`ExecStart` 按你的實際入口改。`TimeoutStopSec` 要蓋住應用 `shutdown.timeout`。這裡**不要**再套 `clusterListen` 或 `pm2-runtime`。

啟用三份：

```bash
systemctl daemon-reload
systemctl enable --now aomex@3001 aomex@3002 aomex@3003
```

`systemctl status aomex@3001` 應顯示 active。三份都起來後，Nginx 才能把流量分到三臺。擴容就是再啟一個 unit，並改 upstream。

### Compose 同棧：一條服務名

[Docker Compose](https://docs.docker.com/compose/) 用一份檔案描述多個容器。映象裡仍是**一個程序一個 `app.listen`**，副本數交給 Compose 或 [Swarm](https://docs.docker.com/engine/swarm/)。Nginx 與 `web` 在同一 compose 網路時，只對外暴露 80/443，反代寫服務名。Docker 會解析同名服務的多個副本，不必手寫 `3001` / `3002`。

專案根目錄的 `compose.yaml` 可以寫成：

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

`web` 不要對外 `publish` 埠，只進 compose 網路。

`deploy` 是 Swarm 語義：`docker stack deploy` 才按檔案起多副本。普通 `docker compose up` 常常忽略 `deploy`。本機沒有 Swarm、只想臨時試副本時：

```bash
docker compose up --scale web=3 -d
# 有 Swarm 時：
# docker stack deploy -c compose.yaml aomex
```

專案根目錄的 `nginx.conf`（給容器裡的 Nginx 用）：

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

瀏覽器開啟 `http://localhost/`，應看到應用的響應。`docker compose ps` 裡 `web` 應有 3 個容器。

開源 Nginx 預設在**啟動 / reload 時**解析主機名並快取。副本已經起來再啟 Nginx（`depends_on: web`）時，上面就能輪詢。之後若又 `scale` 加減副本，需要 `nginx -s reload`（或重啟 Nginx 容器）讓它重新解析；不 reload 的話後端列表仍是舊的。

若希望擴縮後不 reload 也能跟上，再用 Docker 自帶 DNS（`resolver 127.0.0.11`）加變數形式的 `proxy_pass`。多數同棧部署用 upstream + 擴縮後 reload 就夠。Traefik、Caddy 等帶 Docker 發現的閘道器，擴縮時往往不用手 reload。

### 宿主機 Nginx 連容器裡的 Node

Nginx 裝在宿主機、Node 跑在容器裡時，宿主機預設進不了 compose 服務名 `web`。更省事的做法仍是把 Nginx 放進同棧（上一小節）。若必須用宿主機上的 Nginx：

1. 給每個容器對映**不同的宿主機埠**（例如 `3001:3000`、`3002:3000`），upstream 再寫 `127.0.0.1:3001`。這和「同機手寫埠」同一套路。
2. 不要指望一條 `ports: ["3000:3000"]` 再 `--scale web=3`，在普通 Compose 下自動變成三份可區分的宿主機埠。

把宿主機 Nginx 掛進應用所在的 Docker 網路後，也可以改回 `server web:3000`，等價於同棧。

### Kubernetes：Ingress 指到 Service

[Kubernetes](https://kubernetes.io/) 用 [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) 維持 N 個 Pod。Pod 裡仍是單程序。流量路徑是 Ingress（或雲負載均衡）→ [Service](https://kubernetes.io/docs/concepts/services-networking/service/) → Pod。你在 Ingress 裡只填 Service 名，不要把 Pod IP 寫進配置。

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

把 `your-registry/aomex-web:latest` 換成你的映象。應用之後：

```bash
kubectl get pods -l app=aomex-web
```

應看到 3 個 Running。探針、`terminationGracePeriodSeconds` 要大於（或至少覆蓋）應用 `shutdown.timeout`，否則編排會先強殺。[HPA](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) 按 CPU 或自定義指標加減 `replicas`，應用程式碼與 Ingress 後端名都不用改。

Ingress 的 `ingressClassName` 按你叢集實際的控制器改。沒有 Ingress 時，也可以先用 `kubectl port-forward` 或 LoadBalancer 型別的 Service 驗證。

託管容器服務（ECS / Fargate、Cloud Run、Azure Container Apps、阿里雲 ACK / SAE 等）把副本、滾動、探針、入口負載均衡收進控制台：你仍交付**單程序映象**，擴縮與對外入口交給平臺。Nomad 等排程器也是「任務副本 × 單程序」同一模型。

選了編排副本，映象入口就不要再跑 `clusterListen` 或 `pm2-runtime`。關停對接 `SIGTERM` 與 [優雅關停](/zh-TW/web/#shutdown)。

## PaaS 按例項數擴

Fly.io Machines、Render、Heroku 等按「例項數」擴，也屬於編排副本。平臺替你起多份程序並做流量分發。倉庫入口保持單程序 `listen`，用平臺文件裡的 scale / instances 配置調數量即可，不要再疊 `pm2-runtime` 或 `clusterListen`。

限流和快取換共享儲存的細節，見 [限流](/zh-TW/web/security/rate-limit)、[快取](/zh-TW/core/cache)。`listen` / `shutdown` / `proxyIP` 見 [Web 應用入口](/zh-TW/web/)。
