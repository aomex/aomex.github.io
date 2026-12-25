---
outline: deep
---

# Multi-process and scaling

When a single process cannot use all cores or you need higher QPS, you run multiple Node processes. There are only three ways—**pick exactly one**. Stacking them multiplies process count (e.g. `pm2-runtime` plus `clusterListen`, or K8s `replicas` on a service that already runs PM2 cluster):

| Option | Who forks / starts copies | App entry |
| ------ | ------------------------- | --------- |
| **`pm2-runtime`** | PM2 inside the container forks by `instances` | Ordinary single-process `listen` (image `CMD` is `pm2-runtime`) |
| **`clusterListen`** | Node’s built-in `cluster` in the app | Entry becomes `clusterListen({ listen })`—**do not** wrap another process manager |
| **replicas** | Compose / K8s / managed cloud / PaaS / reverse-proxy multi-upstream / systemd multi-unit… start N independent processes | Each copy is ordinary single-process `listen`; image / unit must **not** also run `pm2-runtime` or `clusterListen` |

Two layers:

| Layer | Role |
| ----- | ---- |
| **Who manages processes / replicas** | Whichever of the three you picked: start N copies, restart on crash, rolling deploy |
| **What the app entry does** | replicas or `pm2-runtime`: **one `app.listen` per process**; only `clusterListen` wraps the entry |

In-memory rate limits, memory cache, and in-process `Map`s **do not** share across processes—with multiple replicas, use Redis or similar for counts and sessions. See [Rate limiting](/en/web/security/rate-limit) · [Cache](/en/core/cache).

## How to choose

| Approach | Good for |
| -------- | -------- |
| **`pm2-runtime` (in-container)** | Already containerized; want **multi-process in one container** (cluster) as foreground PID 1 |
| **`clusterListen`** | Single machine / VM: Node built-in `cluster`, no extra process manager |
| **replicas** | Horizontal N single-process copies: Compose `scale` / Swarm, K8s `replicas` / HPA, managed cloud replicas, PaaS instance count; on bare metal, reverse-proxy multi-upstream or systemd multi-unit |

Sections below expand each scenario. All replicas flavors share the same rule (single-process entry; scale outside the app). Cloud consoles that expose “replicas / instances” are not repeated vendor by vendor.

## Single-process entry (shared by replicas and pm2-runtime)

With **replicas** or **`pm2-runtime`**, the entry is ordinary single-process listen. Point image `CMD`, systemd `ExecStart`, and each Node behind a reverse proxy at this file (`pm2-runtime` still runs this entry; PM2 only forks inside the container). If you chose `clusterListen`, use that section’s entry instead—do not mix with this bare `listen`:

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});
app.on('exit', (code) => {
  process.exit(code);
});
app.http({ keepAliveTimeout: 61_000 }).listen(process.env.PORT || 3000);
```

Shutdown ties to [graceful shutdown](/en/web/#shutdown): orchestrator or process manager sends `SIGTERM`; the app drains connections then emits `exit`—call `process.exit(code)` yourself in the entry.

## pm2-runtime (in-container)

Pick this of the three: already containerized and you want **multiple Node processes in one container** (use the cores)—use **`pm2-runtime`**. It is meant to run as foreground PID 1 (handles `SIGTERM`, follows the container lifecycle). The app entry stays the single-process `listen` above; instance count lives in `ecosystem.config.mjs`. Scaffold `--cluster=pm2` generates this file and the Dockerfile `CMD`.

```js
// ecosystem.config.mjs
export const apps = [
  {
    name: 'api',
    script: 'src/web.js',
    instances: 'max', // or a number, e.g. 4
    exec_mode: 'cluster',
    node_args: '--config-file=node.config.json --env-file-if-exists=.env',
  },
];
```

```dockerfile
# Dockerfile: PID 1 inside the container; do not also pm2 start on the host
CMD ["./node_modules/.bin/pm2-runtime", "ecosystem.config.mjs"]
```

Install `pm2` (provides `pm2-runtime`). `instances: 'max'` roughly follows CPU count; a fixed number is easier to reason about. Having picked this path, **do not** also stack `clusterListen`, and **do not** add replicas (`compose --scale` / K8s multi-replica) for the same service—pick one of three; stacking multiplies process count. Local dev can stay single-process `node src/web.ts`; production uses `pm2-runtime` in the image.

## clusterListen

Pick this of the three: no `pm2-runtime`, no orchestrated / systemd multi-replica, but you still want Node’s built-in `cluster` on one machine—use `clusterListen` from `@aomex/web`: the primary only `fork`s and handles signals; **real `listen` runs only in workers**. `WebApp.listen` stays unchanged; workers still use the normal shutdown path.

Put app construction and `listen` inside the `listen` callback so the primary does not run business initialization for nothing. **Each worker** must listen for WebApp `exit` and call `process.exit(code)` (the framework does not exit the process):

```typescript
import { clusterListen, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

clusterListen({
  // [!code focus:18]
  workers: 'max', // or a number, e.g. 4
  listen: async () => {
    const app = new WebApp({
      logger,
      language: { mode: 'fixed', language: 'en-US' },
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

`workers: 'max'` uses `os.availableParallelism()`; you can cap with e.g. `Math.min(4, availableParallelism())`. On `SIGINT` / `SIGTERM`, the primary `disconnect`s workers, waits for exit (then `SIGKILL` on timeout), then `process.exit`.

Workers that exit unexpectedly are re-forked by default (`respawn: true`). For local “crash and stay down” or to cap restarts in production, set the policy in the same config; `onListening` / `onExit` run only on the **primary** for logging:

```typescript
clusterListen({
  // [!code focus:14]
  workers: 4,
  respawn: true,
  respawnDelay: 2_000, // ms before fork again; default 1000
  maxRespawns: 10, // cap unexpected respawns; primary exits 1 if exceeded. Omit for unlimited
  shutdownTimeout: 10_000, // shutdown wait before force kill; default 5000; should be ≥ WebApp shutdown.timeout
  onListening: (worker, address) => {
    logger.info(`worker ${worker.process.pid} listening ${address.port}`);
  },
  onExit: (worker, code, signal) => {
    logger.warn(`worker ${worker.process.pid} exit code=${code} signal=${signal}`);
  },
  listen: async () => {
    const app = new WebApp({
      logger,
      language: { mode: 'fixed', language: 'en-US' },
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

To disable auto-respawn: `respawn: false`. Intentional shutdown and `disconnect` exits are **not** respawned; only unexpected crashes follow the policy above.

| Option                   | Role                                                                | Default                                            |
| ------------------------ | ------------------------------------------------------------------- | -------------------------------------------------- |
| `workers`                | Count, or `'max'`                                                   | (required)                                         |
| `listen`                 | Called **only in workers**: build app and `listen`                  | (required)                                         |
| `respawn`                | Re-`fork` after unexpected worker exit                              | `true`                                             |
| `respawnDelay`           | Milliseconds to wait before fork again                              | `1000`                                             |
| `maxRespawns`            | Cap on unexpected respawns; primary exits with code `1` if exceeded | unlimited                                          |
| `shutdownTimeout`        | How long to wait on shutdown before force kill                      | `5000` (same default as WebApp `shutdown.timeout`) |
| `onListening` / `onExit` | Observe worker listen / exit on primary                             | —                                                  |

::: warning
Pick one of three: if you already chose `pm2-runtime` or replicas (reverse-proxy multi-instance, systemd multi-unit, Docker / managed / K8s / PaaS), **do not** add `clusterListen`.
:::


## Where to put Nginx (replicas)

With **replicas**, you usually still put a reverse proxy (Nginx / Caddy / HAProxy…) in front to split traffic. **Where** that proxy sits relative to Node changes how you write upstream / backends—wrong placement means no connect, or only one instance ever gets traffic.

Compare first, then copy below:

| Where Nginx (the proxy) sits | How you reach each replica |
| ---------------------------- | -------------------------- |
| **Same host** bare metal / systemd multi-port | Hand-write upstream `127.0.0.1:3001`, `3002`… |
| **Across hosts** / multiple VMs | Upstream each machine’s `IP:PORT` |
| **Compose / Swarm same stack** | One `server web:3000;`; Docker DNS returns every replica IP |
| **Host** Nginx → Node **in containers** | Prefer putting Nginx on the same Docker network (row above); if it must stay on the host, map a **distinct host port** per container and list those in upstream (awkward with `--scale`—same-stack is easier) |
| **Kubernetes** | Ingress (or cloud LB) → **Service** → Pods; **do not** hand-write Pod IPs |

In every case, configure [proxyIP](/en/web/) on WebApp, or rate-limit keys and audit logs see the proxy instead of the client. Caddy / HAProxy / Traefik follow the same idea: placement decides “IP list, service name, or Service object”.

### Same host: hand-written ports

Bare metal or systemd multi-unit: one `PORT` per Node. When Nginx shares the host, list those local ports in upstream.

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

Scaling means more processes plus upstream edits; health checks and drain stay with the proxy or your deploy scripts. Across hosts, swap `127.0.0.1` for each machine’s private IP—the `location` block stays the same.

systemd multi-unit is a common same-host layout (boot start, journal logs), one `PORT` per instance, still behind the Nginx above:

```ini
# /etc/systemd/system/aomex@.service snippet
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

`TimeoutStopSec` should cover the app’s `shutdown.timeout`. **Do not** wrap `clusterListen` or `pm2-runtime` inside `ExecStart`.

### Compose same stack: one service name

The image still runs **one process with one `app.listen`**; replica count is Compose / Swarm’s job. When Nginx shares the **same compose network** as `web`, expose only 80/443 and proxy by service name—Docker DNS resolves **every replica of that service name**, so you do **not** hand-write `3001`/`3002`/`3003`.

```yaml
# compose.yaml
services:
  web:
    build: .
    environment:
      PORT: '3000'
    # no host publish; compose network only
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
# no Swarm locally, quick replica test:
# docker compose up --scale web=3 -d
```

`deploy` is Swarm semantics: only `docker stack deploy` (or compatible tools) honors multi-replica from the file. Plain `docker compose up` often **ignores** `deploy`; use `--scale web=3` for a quick local test.

```nginx
# nginx.conf (same network as web)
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

Open-source Nginx resolves hostnames at **startup / reload** by default and caches the result. When replicas are up before Nginx starts (`depends_on: web`), the config above round-robins. After a later `scale`, run **`nginx -s reload`** (or restart the Nginx container) so it re-resolves; without reload the peer list stays stale.

To follow scale **without reload**, use Docker DNS (`resolver 127.0.0.11`) plus variable `proxy_pass` (`set $upstream web; proxy_pass http://$upstream:3000;`) and re-resolve on the `valid` interval. For most same-stack deploys, upstream plus reload after scale is enough.

Traefik / Caddy with a Docker provider can discover replicas via labels without hand-writing `resolver`.

### Host Nginx → containerized Node

If Nginx is on the host and Node runs in containers, the host **cannot** resolve compose service name `web` by default. Easiest fix: put Nginx in the same stack (previous subsection). If it must stay on the host:

1. Map a **distinct host port** per container (e.g. `3001:3000`, `3002:3000`) and list `127.0.0.1:3001`… in upstream—same pattern as “same host: hand-written ports”.
2. Do not expect a single `ports: ["3000:3000"]` plus `--scale web=3` on plain Compose to yield three distinct host ports; Swarm ingress publishing is a different, heavier setup.

`docker network connect` the host Nginx into the app network and you can go back to `server web:3000`—same as same-stack.

### Kubernetes: Ingress → Service

Still **replicas**: one process per Pod; Deployment owns replica count. Traffic path is **Ingress (or cloud LB) → Service → Endpoints (Pods)**. In Ingress you only name the Service—**never** paste Pod IPs into Nginx.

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
# with ingress-nginx: backend is the Service only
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

Probes and `terminationGracePeriodSeconds` should be greater than (or at least cover) the app’s `shutdown.timeout`, or the orchestrator may kill first. HPA changes `replicas` by CPU / custom metrics; app code and Ingress backend name stay unchanged.

Managed container services (AWS ECS/Fargate, Google Cloud Run, Azure Container Apps, Alibaba Cloud ACK/SAE, etc.) fold replicas, rolling updates, probes, and the front LB into console or Terraform: you still ship a **single-process image** and let the platform scale and expose it. Schedulers like HashiCorp Nomad use the same model—job replicas × single-process task.

With replicas chosen, the image entry must **not** also run `clusterListen` or `pm2-runtime` (those are the other two paths). Shutdown is `SIGTERM` tied to [graceful shutdown](/en/web/#shutdown).

## PaaS horizontal scaling

Also **replicas**: Fly.io Machines, Render services, Heroku dynos, and similar scale by “instance count”. The platform starts multiple processes and routes traffic; keep a single-process `listen` entry in the repo and adjust count via the platform’s scale / instances settings—do not also stack `pm2-runtime` or `clusterListen`.

## Next steps

- [App entry](/en/web/): `listen` / `shutdown` / proxyIP
- [Rate limiting](/en/web/security/rate-limit): shared store with multiple replicas
- [Cache](/en/core/cache): sessions and Redis adapters
