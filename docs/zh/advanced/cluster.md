---
outline: deep
---

# 多进程与扩容

单进程吃不满多核、或想扛更高 QPS 时，会用到「多份 Node」。扩法只有三种，**三选一**——叠着用会把进程数乘起来（例如容器里 `pm2-runtime` 再套 `clusterListen`，或对已跑 PM2 cluster 的服务再开 K8s `replicas`）：

| 选哪条                   | 谁在 fork / 起副本                                                                 | 应用入口                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **`pm2-runtime`**        | 容器内 PM2 按 `instances` fork                                                     | 普通单进程 `listen`（镜像 `CMD` 走 `pm2-runtime`）                                     |
| **`clusterListen`**      | 应用里 Node 自带 `cluster`                                                         | 入口改成 `clusterListen({ listen })`，**不要**再套进程管理器                           |
| **replicas**（编排副本） | Compose / K8s / 云托管 / PaaS / 反代多 upstream / systemd 多 unit… 起 N 份独立进程 | 每份都是普通单进程 `listen`；镜像 / unit **不要**再跑 `pm2-runtime` 或 `clusterListen` |

先认清两层分工：

| 层                    | 干什么                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| **进程 / 副本谁来管** | 上面三选一里选中的那一方：起几份、挂了拉起、滚动发布                                                      |
| **应用入口写什么**    | 选了 replicas 或 `pm2-runtime`：**一份进程里只 `app.listen` 一次**；只有选 `clusterListen` 才改入口包一层 |

内存限流、memory 缓存、进程内 Map **不会**跨进程共享——多副本时计数与 session 要换 Redis 等外置存储，见 [限流](/zh/web/security/rate-limit) · [缓存](/zh/core/cache)。

## 怎么选

| 方式                        | 适合什么                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **`pm2-runtime`（容器内）** | 已容器化，想要**单容器多进程**（cluster）；作 PID 1 前台跑                                                                            |
| **`clusterListen`**         | 单机 / VM，用 Node 自带 `cluster`，不另装进程管理器                                                                                   |
| **replicas**                | 横向起 N 份单进程：Compose `scale` / Swarm、K8s `replicas` / HPA、云托管副本、PaaS 实例数；裸机则是反代多 upstream 或 systemd 多 unit |

下面按场景展开。replicas 各形态共用同一原则（入口单进程、扩缩交给外面），云厂商控制台点「副本 / instances」的不再逐家复述命令。

## 单进程入口（replicas 与 pm2-runtime 共用）

选了 **replicas** 或 **`pm2-runtime`** 时，入口文件都是普通单进程 listen。镜像 `CMD`、systemd `ExecStart`、反代后面的每个 Node 都指向这份即可（`pm2-runtime` 仍跑这份入口，只是由 PM2 在容器里 fork 多份；选了 `clusterListen` 则改用下一节写法，不要混用这份裸 `listen`）：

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

关停对接 [优雅关停](/zh/web/#shutdown)：编排或进程管理器发 `SIGTERM`，应用排空连接后触发 `exit`；入口里要自己 `process.exit(code)`。

## pm2-runtime（容器内）

三选一里选了这条：已容器化、又想**一个容器里**跑多份 Node（吃满多核）时，用 **`pm2-runtime`**：它适合当前台 PID 1（接 `SIGTERM`、跟容器生命周期走）。业务入口仍是上面的单进程 `listen`；实例数写在 `ecosystem.config.mjs`。脚手架 `--cluster=pm2` 会生成这份配置与 Dockerfile `CMD`。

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

依赖装 `pm2`（提供 `pm2-runtime`）。`instances: 'max'` 大致按 CPU；写成数字更可控。选了这条就**不要**再叠 `clusterListen`，也**不要**对同一服务再开 replicas（`compose --scale` / K8s 多副本）——三选一，叠了进程数会乘起来。本地开发仍可单进程 `node src/web.ts`；生产走镜像里的 `pm2-runtime`。

## clusterListen

三选一里选了这条：不想装 `pm2-runtime`、也不用编排 / systemd 多副本，又要在一台机器上用 Node 自带 `cluster` 时，用 `@aomex/web` 的 `clusterListen`：primary 只负责 `fork` / 收信号，**真正 `listen` 只在 worker 里跑**。不改 `WebApp.listen` 本身，worker 里仍走原来的关停链路。

把建 App、`listen` 放进 `listen` 回调，避免 primary 白跑一遍业务初始化。**每个 worker** 须监听 `WebApp` 的 `exit` 并自行 `process.exit(code)`（框架不自动退出进程）：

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

`workers: 'max'` 用 `os.availableParallelism()`；也可以写成 `Math.min(4, availableParallelism())` 先封顶。primary 收到 `SIGINT` / `SIGTERM` 时会 `disconnect` 各 worker，等它们退出（超时 `SIGKILL`），再 `process.exit`。

默认 worker **意外退出会再 fork**（`respawn: true`）。本地调试「挂一个就停」或生产要限制拉起次数时，把策略写进同一份配置；`onListening` / `onExit` 只在 **primary** 上跑，方便打日志：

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

完全不要自动拉起时：`respawn: false`。主动关机、`disconnect` 导致的退出**不会** respawn；只有意外挂掉才按上面的策略拉起。

| 选项                     | 干什么                                       | 默认     |
| ------------------------ | -------------------------------------------- | -------- |
| `workers`                | 数量，或 `'max'`                             | （必填） |
| `listen`                 | **仅 worker** 里调用：建 App 并 `listen`     | （必填） |
| `respawn`                | worker 意外退出后是否再 `fork`               | `true`   |
| `respawnDelay`           | 再 fork 前等多少毫秒                         | `1000`   |
| `maxRespawns`            | 意外拉起次数上限；超限 primary 以码 `1` 关机 | 不限制   |
| `shutdownTimeout`        | 关机等多久，超时强杀                         | `5000`   |
| `onListening` / `onExit` | primary 上观察 worker 监听 / 退出            | —        |

::: warning
三选一：已经选了 `pm2-runtime` 或 replicas（反代多实例、systemd 多 unit、Docker / 云托管 / K8s / PaaS）时，**不要再**套 `clusterListen`。
:::

## Nginx 放哪、怎么连（replicas）

选了 **replicas**，副本前面通常还有一层反代（Nginx / Caddy / HAProxy…）把流量分出去。反代相对 Node **站的位置不同**，upstream / 后端地址写法就不一样——抄错位置会连不上，或永远只打到一台。

先对照再往下抄：

| Nginx（反代）在哪                    | 怎么连到各副本                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **同机**裸机 / systemd 多端口        | upstream 手写 `127.0.0.1:3001`、`3002`…                                                                                                         |
| **跨机** / 多 VM                     | upstream 写各机 `IP:PORT`                                                                                                                       |
| **Compose / Swarm 同栈**             | 一条 `server web:3000;`，Docker DNS 解析出多副本 IP                                                                                             |
| **宿主机** Nginx → **容器**里的 Node | 优先把 Nginx 也放进同一 Docker 网络（同上一条）；硬要宿主机包，就给每个容器映射不同宿主机端口再手写进 upstream（和 `--scale` 不合拍，不如同栈） |
| **Kubernetes**                       | Ingress（或云 LB）→ **Service** → Pod；**不要**手写 Pod IP                                                                                      |

不论哪种，WebApp 都要配准 [proxyIP](/zh/web/)，否则限流键、审计日志会看到代理地址而不是客户端。Caddy / HAProxy / Traefik 换皮同理：位置决定「填 IP、填服务名、还是交给 Service」。

### 同机：手写端口

裸机或 systemd 多 unit：每个 Node 一个 `PORT`，Nginx 与它们同机时，upstream 列出本机端口即可。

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

扩容 = 多起几个进程并改 upstream；健康检查、连接排空由代理或发布脚本负责。跨机时把 `127.0.0.1` 换成各机内网 IP，`location` 段不用改。

systemd 多 unit 是同机写法的常见落地（开机自启、journal 日志），每个实例一个 `PORT`，前面仍挂上面这份 Nginx：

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

`TimeoutStopSec` 要盖住应用 `shutdown.timeout`。`ExecStart` 里**不要**再套 `clusterListen` 或 `pm2-runtime`。

### Compose 同栈：一条服务名

镜像里仍是**一个进程一个 `app.listen`**，副本数交给 Compose / Swarm。Nginx 与 `web` **同一 compose 网络**时，只暴露 80/443，反代写服务名——Docker DNS 会对**同名服务的多个副本**做解析，**不必**手写 `3001`/`3002`/`3003`。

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

`deploy` 是 Swarm 语义：`docker stack deploy`（或兼容工具）才按文件起多副本。普通 `docker compose up` **常会忽略** `deploy`，可用 `--scale web=3` 临时指定。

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

开源 Nginx 默认在**启动 / reload 时**解析主机名并缓存。副本已经起来再启 Nginx（`depends_on: web`）时，上面就能轮询。之后若又 `scale` 加减副本，需要 **`nginx -s reload`**（或重启 Nginx 容器）让它重新解析；不 reload 的话 peer 列表仍是旧的。

若希望扩缩后**不 reload**也能跟上，再用 Docker DNS（`resolver 127.0.0.11`）+ 变量形式的 `proxy_pass`（`set $upstream web; proxy_pass http://$upstream:3000;`），按 `valid` 周期重新解析。多数同栈部署用 upstream + 扩缩后 reload 就够。

Traefik / Caddy 等带 Docker provider 的网关可以按标签发现副本，扩缩时往往不用手 reload。

### 宿主机 Nginx → 容器 Node

Nginx 装在宿主机、Node 跑在容器里时，宿主机默认**进不了** compose 服务名 `web`。更省事的做法仍是把 Nginx 放进同栈（上一小节）。若必须用宿主机包：

1. 给每个容器映射**不同的宿主机端口**（例如 `3001:3000`、`3002:3000`），upstream 再写 `127.0.0.1:3001`…——和「同机手写端口」同一套路。
2. 不要指望一条 `ports: ["3000:3000"]` 再 `--scale web=3` 在普通 Compose 下自动变成三份可区分的宿主机端口； Swarm 的 ingress 发布另当别论，配置也更绕。

把宿主机 Nginx 用 `docker network connect` 挂进应用网络后，也可以改回 `server web:3000`，等价于同栈。

### Kubernetes：Ingress → Service

同属 replicas：Pod 内单进程，副本数交给 Deployment。流量路径是 **Ingress（或云 LB）→ Service → Endpoints（Pod）**；你在 Ingress 里只填 Service 名，**不要**把 Pod IP 写进 Nginx。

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

探针、`terminationGracePeriodSeconds` 要大于（或至少覆盖）应用 `shutdown.timeout`，否则编排会先强杀。HPA 按 CPU / 自定义指标加减 `replicas`，应用代码与 Ingress 后端名都不用改。

托管容器服务（AWS ECS/Fargate、Google Cloud Run、Azure Container Apps、阿里云 ACK/SAE 等）把「副本、滚动、探针、入口 LB」收进控制台或 Terraform：你仍交付**单进程镜像**，扩缩与对外入口交给平台。HashiCorp Nomad 等调度器也是「job 副本 × 单进程任务」同一模型。

选了 replicas，镜像入口就**不要**再跑 `clusterListen` 或 `pm2-runtime`（那是另两条路）。关停对接 `SIGTERM` 与 [优雅关停](/zh/web/#shutdown)。

## PaaS 横向扩展

同属 **replicas**：Fly.io Machines、Render services、Heroku dynos 等按「实例数」扩。平台替你起多份进程并做流量分发；仓库入口保持单进程 `listen`，用平台文档里的 scale / instances 配置调数量即可，不必再叠 `pm2-runtime` 或 `clusterListen`。

## 下一步

- [应用入口](/zh/web/)：`listen` / `shutdown` / proxyIP
- [限流](/zh/web/security/rate-limit)：多副本换共享 store
- [缓存](/zh/core/cache)：session 与 Redis 适配器
