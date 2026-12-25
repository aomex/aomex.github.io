---
outline: deep
---

# 多进程与扩容

一台机器上的 Node 默认只跑**一个进程**，通常只吃得满一颗 CPU 核。接口变多、核也用不完时，就要同时跑好几份 Node。扩法只有三种，**只选其中一种**。叠着用会把进程数乘起来：例如容器里已经用 `pm2-runtime` 起了 4 个进程，外面再 `--scale` 3 份容器，实际就是 12 个进程，端口、内存、数据库连接都会乱。

第一次扩容，先确认你现在的入口是普通的 `app.listen(...)`，服务能单进程跑通。入口写法见 [Web 应用入口](/zh/web/)。然后按下表选一条路，把本页对应小节做完。

| 你选哪条 | 谁来起多份进程 | 应用入口写什么 |
| --- | --- | --- |
| [`pm2-runtime`](#在容器里用-pm2-runtime-起多进程) | 容器里的 [PM2](https://pm2.keymetrics.io/) 按配置 fork | 仍是单进程 `listen`；镜像 `CMD` 改走 `pm2-runtime` |
| [`clusterListen`](#clusterlisten) | 应用里 Node 自带的 [cluster](https://nodejs.org/api/cluster.html) | 入口改成 `clusterListen({ listen })`，外面不要再套进程管理器 |
| [编排副本](#用编排起多份单进程) | [Docker Compose](https://docs.docker.com/compose/)、[Kubernetes](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)、云托管、前面的 [Nginx](https://nginx.org/en/docs/) | 每份都是普通单进程 `listen`；镜像里不要再跑 `pm2-runtime` 或 `clusterListen` |

两层分工先分清：

- **进程 / 副本谁来管**：起几份、挂了拉起、滚动发布，交给你选中的那一方。
- **应用入口写什么**：选了编排副本或 `pm2-runtime` 时，一份进程里只 `app.listen` 一次；只有选 `clusterListen` 才改入口包一层。

内存限流、memory 缓存、进程内 Map **不会**跨进程共享。多份进程时，计数和 session 要换 Redis 等外置存储，见 [限流](/zh/web/security/rate-limit)、[缓存](/zh/core/cache)。

## 先选路

| 方式 | 适合什么 |
| --- | --- |
| `pm2-runtime`（容器内） | 已经用 [Docker](https://docs.docker.com/) 打包，又想**一个容器里**跑多份 Node，吃满这台机器的核 |
| `clusterListen` | 单机或虚拟机，不想再装 PM2，用 Node 自带 `cluster` |
| 编排副本 | 横向起 N 份单进程：Compose `scale`、K8s `replicas`、云托管副本；裸机则是 Nginx 后面挂多个端口，或 systemd 多个 unit |

本地开发继续单进程即可。生产再按上表换。脚手架创建项目时，`--cluster=pm2` 会生成 PM2 配置和 Dockerfile；`--cluster=cluster-listen` 会改入口。默认是单进程。

## 编排副本和 pm2-runtime 共用的入口

选了编排副本或 `pm2-runtime` 时，`src/web.ts` 保持普通单进程 listen。镜像 `CMD`、systemd 的 `ExecStart`、Nginx 后面的每个 Node，都指向这份即可。`pm2-runtime` 也跑这份入口，只是由 PM2 在容器里 fork 多份。选了 `clusterListen` 则改用后面那一节，不要和这份裸 `listen` 混用。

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

前面有 Nginx 时，常把 Node 的保活略大于反代，见 [Web 应用入口](/zh/web/)。编排或进程管理器发 `SIGTERM` 时，应用会排空连接，见 [shutdown](/zh/web/#shutdown)。`pm2-runtime` 和编排拉起的每一份都是这个单进程入口，不必再包一层 `clusterListen`。

`proxyIP` 要配准。前面有一层反代时，限流键、审计日志否则会看到代理地址而不是客户端，见 [proxyIP](/zh/web/#proxyip)。

## 在容器里用 pm2-runtime 起多进程

[PM2](https://pm2.keymetrics.io/) 是 Node 的进程管理器。容器里用它的前台模式 [`pm2-runtime`](https://pm2.keymetrics.io/docs/usage/docker-pm2-nodejs/)：它适合当 PID 1，能接 `SIGTERM`，跟容器生命周期走。集群模式见 [Cluster Mode](https://pm2.keymetrics.io/docs/usage/cluster-mode/)。

什么时候走这条：已经容器化，又想一个容器里跑多份 Node。业务入口仍是上一节的单进程 `listen`。实例数写在 `ecosystem.config.mjs`。

在**项目根目录**安装 PM2（包里带 `pm2-runtime`）：

```bash
pnpm add pm2
```

项目根目录新建 `ecosystem.config.mjs`。若你用脚手架 `--cluster=pm2`，这份文件通常已经有了，对照改即可：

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

`script` 指向**构建后的**入口。脚手架 TypeScript 项目构建后常见是 `src/web.js`；你的产物路径不同时，按实际文件改。`instances: 'max'` 大致按 CPU 核数；写成具体数字（例如 `4`）更好控。`exec_mode: 'cluster'` 才会按 `instances` fork 多份并共享端口。

若还没有 Dockerfile，先把现有单进程镜像跑通。然后不要再写 `node src/web.js`，改成让 `pm2-runtime` 当前台进程：

```dockerfile
# Dockerfile
CMD ["./node_modules/.bin/pm2-runtime", "ecosystem.config.mjs"]
```

本地开发仍可用 `pnpm start` 或 `node --import tsx/esm --watch src/web.ts`，保持单进程。生产走镜像里的 `pm2-runtime`。不要在宿主机再执行 `pm2 start`：容器已经当 PID 1 在跑了。

构建并启动后，看容器日志里是否出现多份监听，再用 curl 打接口：

```bash
docker build -t aomex-api .
docker run --rm -p 3000:3000 aomex-api
```

另开终端：

```bash
curl -s http://localhost:3000/hello
```

应仍返回你单进程时看到的 JSON。`CMD` 写错、或 `script` 指到不存在的文件时，容器会立刻退出，日志里能看到找不到入口。

选了这条就不要再套 `clusterListen`，也不要对同一服务再开编排副本（`compose --scale`、K8s 多副本）。叠了进程数会乘起来。

## clusterListen

不想装 PM2、也不用编排或 systemd 多副本，又要在一台机器上用 Node 自带 [cluster](https://nodejs.org/api/cluster.html) 时，用 `@aomex/web` 的 `clusterListen`。主进程（primary）只负责 fork 和工作进程收信号；真正 `listen` 只在工作进程（worker）里跑。`WebApp.listen` 本身不用改，worker 里仍走原来的关停链路。

把建 App、`listen` 放进 `listen` 回调，避免主进程白跑一遍业务初始化。每个 worker 须监听 `WebApp` 的 `exit` 并自行 `process.exit(code)`。

打开 `src/web.ts`，把原来的 `app.listen(...)` 换成：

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

`workers: 'max'` 使用本机可用核数；也可以先封顶，例如写成 `4`。在项目根目录启动后，终端里应能看到多份进程（可用 `ps` 看 Node）。再用浏览器或 curl 访问原来的地址，响应应和单进程时一样。

主进程收到 `SIGINT` / `SIGTERM` 时，会让各 worker 断开，等它们退出（超时会强杀），再退出自己。

默认 worker **意外退出会再 fork**（`respawn: true`）。本地调试「挂一个就停」，或生产要限制拉起次数时，把策略写进同一份配置。`onListening` / `onExit` 只在主进程上跑，方便打日志：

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

完全不要自动拉起时写 `respawn: false`。主动关机、断开导致的退出**不会**再拉起；只有意外挂掉才按上面的策略拉起。

| 选项 | 干什么 | 默认 |
| --- | --- | --- |
| `workers` | 数量，或 `'max'` | 必填 |
| `listen` | 只在 worker 里调用：建 App 并 `listen` | 必填 |
| `respawn` | worker 意外退出后是否再 fork | `true` |
| `respawnDelay` | 再 fork 前等多少毫秒 | `1000` |
| `maxRespawns` | 意外拉起次数上限；超限主进程以码 `1` 退出 | 不限制 |
| `shutdownTimeout` | 关机等多久，超时强杀，单位毫秒 | `5000` |
| `onListening` / `onExit` | 主进程上观察 worker 监听 / 退出 | 不写就不打这些日志 |

`shutdownTimeout` 宜大于或等于 WebApp 的 `shutdown.timeout`（默认 5 秒）。写得太短，慢请求还没排空就被强杀。

已经选了 `pm2-runtime` 或编排副本（反代多实例、systemd 多 unit、Docker、云托管、K8s、PaaS）时，不要再套 `clusterListen`。

## 用编排起多份单进程

编排副本的意思是：外面起 N 份**互不嵌套**的 Node，每份都是普通单进程 `listen`。扩缩、滚动发布交给外面。你的仓库入口不要再跑 `clusterListen` 或 `pm2-runtime`。

副本前面通常还有一层反代，把流量分出去。反代相对 Node **站的位置不同**，后端地址写法就不一样。抄错位置会连不上，或永远只打到一台。

| 反代在哪 | 怎么连到各副本 |
| --- | --- |
| 同机裸机 / systemd 多端口 | upstream 手写 `127.0.0.1:3001`、`3002`… |
| 跨机 / 多台虚拟机 | upstream 写各机 `IP:PORT` |
| Compose / Swarm 同一网络 | 一条 `server web:3000;`，Docker DNS 解析出多副本 |
| 宿主机 Nginx → 容器里的 Node | 优先把 Nginx 也放进同一 Docker 网络；必须留在宿主机时，给每个容器映射不同宿主机端口再手写进 upstream |
| Kubernetes | Ingress（或云负载均衡）→ Service → Pod；不要手写 Pod IP |

不论哪种，WebApp 都要配准 [proxyIP](/zh/web/#proxyip)。Caddy、HAProxy、Traefik 换皮同理：位置决定填 IP、填服务名，还是交给 Service。

### 同机：Nginx 按端口分流

[Nginx](https://nginx.org/en/docs/) 是常见的反向代理和负载均衡。同一台机器上起多个 Node、每个听不同端口时，用 [upstream](https://nginx.org/en/docs/http/ngx_http_upstream_module.html) 把请求分出去。

先起三份进程，端口分别是 3001、3002、3003。systemd 的写法见下一小节；临时调试也可以开三个终端，分别设 `PORT=3001` 再启动入口。

然后写 Nginx 配置（路径因发行版而异，常见是 `/etc/nginx/conf.d/aomex.conf`）：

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

改完后检查并重载：

```bash
nginx -t
nginx -s reload
```

`nginx -t` 应显示 syntax is ok。再请求 `http://本机/`（或你配的域名），应打到后面的 Node。upstream 漏写某一台、或 Node 没在对应端口听着时，偶发 502。跨机时把 `127.0.0.1` 换成各机内网 IP，`location` 段不用改。

WebApp 前面有 Nginx 时，把 `proxyIP` 配成认转发头，并带上 `X-Forwarded-For`，否则日志里的 IP 会变成 `127.0.0.1`。

### systemd 多 unit

[systemd](https://www.freedesktop.org/software/systemd/man/systemd.service.html) 管 Linux 上的开机自启和服务。同机多进程的常见落地是：每个实例一个 `PORT`，前面仍挂上一节的 Nginx。

新建 `/etc/systemd/system/aomex@.service`（`%i` 会变成你启动时写的端口）：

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

`ExecStart` 按你的实际入口改。`TimeoutStopSec` 要盖住应用 `shutdown.timeout`。这里**不要**再套 `clusterListen` 或 `pm2-runtime`。

启用三份：

```bash
systemctl daemon-reload
systemctl enable --now aomex@3001 aomex@3002 aomex@3003
```

`systemctl status aomex@3001` 应显示 active。三份都起来后，Nginx 才能把流量分到三台。扩容就是再启一个 unit，并改 upstream。

### Compose 同栈：一条服务名

[Docker Compose](https://docs.docker.com/compose/) 用一份文件描述多个容器。镜像里仍是**一个进程一个 `app.listen`**，副本数交给 Compose 或 [Swarm](https://docs.docker.com/engine/swarm/)。Nginx 与 `web` 在同一 compose 网络时，只对外暴露 80/443，反代写服务名。Docker 会解析同名服务的多个副本，不必手写 `3001` / `3002`。

项目根目录的 `compose.yaml` 可以写成：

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

`web` 不要对外 `publish` 端口，只进 compose 网络。

`deploy` 是 Swarm 语义：`docker stack deploy` 才按文件起多副本。普通 `docker compose up` 常常忽略 `deploy`。本机没有 Swarm、只想临时试副本时：

```bash
docker compose up --scale web=3 -d
# 有 Swarm 时：
# docker stack deploy -c compose.yaml aomex
```

项目根目录的 `nginx.conf`（给容器里的 Nginx 用）：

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

浏览器打开 `http://localhost/`，应看到应用的响应。`docker compose ps` 里 `web` 应有 3 个容器。

开源 Nginx 默认在**启动 / reload 时**解析主机名并缓存。副本已经起来再启 Nginx（`depends_on: web`）时，上面就能轮询。之后若又 `scale` 加减副本，需要 `nginx -s reload`（或重启 Nginx 容器）让它重新解析；不 reload 的话后端列表仍是旧的。

若希望扩缩后不 reload 也能跟上，再用 Docker 自带 DNS（`resolver 127.0.0.11`）加变量形式的 `proxy_pass`。多数同栈部署用 upstream + 扩缩后 reload 就够。Traefik、Caddy 等带 Docker 发现的网关，扩缩时往往不用手 reload。

### 宿主机 Nginx 连容器里的 Node

Nginx 装在宿主机、Node 跑在容器里时，宿主机默认进不了 compose 服务名 `web`。更省事的做法仍是把 Nginx 放进同栈（上一小节）。若必须用宿主机上的 Nginx：

1. 给每个容器映射**不同的宿主机端口**（例如 `3001:3000`、`3002:3000`），upstream 再写 `127.0.0.1:3001`。这和「同机手写端口」同一套路。
2. 不要指望一条 `ports: ["3000:3000"]` 再 `--scale web=3`，在普通 Compose 下自动变成三份可区分的宿主机端口。

把宿主机 Nginx 挂进应用所在的 Docker 网络后，也可以改回 `server web:3000`，等价于同栈。

### Kubernetes：Ingress 指到 Service

[Kubernetes](https://kubernetes.io/) 用 [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) 维持 N 个 Pod。Pod 里仍是单进程。流量路径是 Ingress（或云负载均衡）→ [Service](https://kubernetes.io/docs/concepts/services-networking/service/) → Pod。你在 Ingress 里只填 Service 名，不要把 Pod IP 写进配置。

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

把 `your-registry/aomex-web:latest` 换成你的镜像。应用之后：

```bash
kubectl get pods -l app=aomex-web
```

应看到 3 个 Running。探针、`terminationGracePeriodSeconds` 要大于（或至少覆盖）应用 `shutdown.timeout`，否则编排会先强杀。[HPA](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) 按 CPU 或自定义指标加减 `replicas`，应用代码与 Ingress 后端名都不用改。

Ingress 的 `ingressClassName` 按你集群实际的控制器改。没有 Ingress 时，也可以先用 `kubectl port-forward` 或 LoadBalancer 类型的 Service 验证。

托管容器服务（ECS / Fargate、Cloud Run、Azure Container Apps、阿里云 ACK / SAE 等）把副本、滚动、探针、入口负载均衡收进控制台：你仍交付**单进程镜像**，扩缩与对外入口交给平台。Nomad 等调度器也是「任务副本 × 单进程」同一模型。

选了编排副本，镜像入口就不要再跑 `clusterListen` 或 `pm2-runtime`。关停对接 `SIGTERM` 与 [优雅关停](/zh/web/#shutdown)。

## PaaS 按实例数扩

Fly.io Machines、Render、Heroku 等按「实例数」扩，也属于编排副本。平台替你起多份进程并做流量分发。仓库入口保持单进程 `listen`，用平台文档里的 scale / instances 配置调数量即可，不要再叠 `pm2-runtime` 或 `clusterListen`。

限流和缓存换共享存储的细节，见 [限流](/zh/web/security/rate-limit)、[缓存](/zh/core/cache)。`listen` / `shutdown` / `proxyIP` 见 [Web 应用入口](/zh/web/)。
