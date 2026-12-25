---
outline: deep
---

# Multi-process and scaling

Node on one machine runs **one process** by default, and usually only fills one CPU core. When traffic grows and cores sit idle, you run several Node copies at once. There are only three ways to scale, and you **pick exactly one**. Stacking them multiplies process count: if a container already starts 4 processes with `pm2-runtime`, and you `--scale` 3 containers outside, you actually get 12 processes, and ports, memory, and database connections get messy.

The first time you scale, confirm the current entry is ordinary `app.listen(...)` and the service runs in a single process. Entry writing is on [Web app entry](/en/web/). Then pick a path from the table and finish the matching section on this page.

| You pick | Who starts the extra processes | What the app entry writes |
| --- | --- | --- |
| [`pm2-runtime`](#run-multiple-processes-with-pm2-runtime-in-a-container) | [PM2](https://pm2.keymetrics.io/) inside the container forks from config | Still single-process `listen`; image `CMD` switches to `pm2-runtime` |
| [`clusterListen`](#clusterlisten) | Node’s built-in [cluster](https://nodejs.org/api/cluster.html) in the app | Entry becomes `clusterListen({ listen })`; do not wrap another process manager outside |
| [Orchestrated replicas](#start-n-single-process-copies-with-an-orchestrator) | [Docker Compose](https://docs.docker.com/compose/), [Kubernetes](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/), managed cloud, [Nginx](https://nginx.org/en/docs/) in front | Each copy is ordinary single-process `listen`; the image must not also run `pm2-runtime` or `clusterListen` |

Split the two layers first:

- **Who manages processes / replicas**: start N copies, restart on crash, rolling deploy — that belongs to whichever side you picked.
- **What the app entry writes**: if you picked orchestrated replicas or `pm2-runtime`, one process only calls `app.listen` once. Only `clusterListen` wraps the entry.

In-memory rate limits, memory cache, and in-process `Map`s **do not** share across processes. With several processes, counts and sessions need Redis or similar external storage; see [Rate limiting](/en/web/security/rate-limit) and [Cache](/en/core/cache).

## Pick a path first

| Approach | Fits when |
| --- | --- |
| `pm2-runtime` (in the container) | You already package with [Docker](https://docs.docker.com/), and you want **several Node copies in one container** to fill that machine’s cores |
| `clusterListen` | Single machine or VM; you do not want PM2, and you use Node’s built-in `cluster` |
| Orchestrated replicas | Horizontal N single-process copies: Compose `scale`, K8s `replicas`, managed cloud replicas; on bare metal, Nginx in front of several ports, or several systemd units |

Local development can stay single-process. Switch for production using the table. When the scaffold creates a project, `--cluster=pm2` generates PM2 config and a Dockerfile; `--cluster=cluster-listen` changes the entry. The default is single-process.

## Shared entry for orchestrated replicas and pm2-runtime

If you picked orchestrated replicas or `pm2-runtime`, `src/web.ts` stays ordinary single-process listen. Image `CMD`, systemd `ExecStart`, and each Node behind Nginx can all point at this file. `pm2-runtime` also runs this entry; PM2 just forks several copies inside the container. If you picked `clusterListen`, use the later section instead. Do not mix it with this bare `listen`.

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.http({ keepAliveTimeout: 65_000 }).listen(process.env.PORT || 3000);
```

When Nginx sits in front, keep-alive on Node is often slightly longer than the proxy; see [Web app entry](/en/web/). When an orchestrator or process manager sends `SIGTERM`, the app drains connections; see [shutdown](/en/web/#shutdown). Every copy started by `pm2-runtime` or an orchestrator is this single-process entry. You do not wrap `clusterListen` on top.

Set `proxyIP` correctly. With a reverse proxy in front, rate-limit keys and audit logs otherwise see the proxy address instead of the client; see [proxyIP](/en/web/#proxyip).

## Run multiple processes with pm2-runtime in a container

[PM2](https://pm2.keymetrics.io/) is a process manager for Node. In a container, use its foreground mode [`pm2-runtime`](https://pm2.keymetrics.io/docs/usage/docker-pm2-nodejs/): it can sit as PID 1, handle `SIGTERM`, and follow the container lifecycle. Cluster mode is on [Cluster Mode](https://pm2.keymetrics.io/docs/usage/cluster-mode/).

When to take this path: already containerized, and you want several Node copies in one container. The business entry is still the single-process `listen` from the previous section. Instance count lives in `ecosystem.config.mjs`.

Install PM2 in the **project root** (the package includes `pm2-runtime`):

```bash
pnpm add pm2
```

Create `ecosystem.config.mjs` in the project root. If you used the scaffold with `--cluster=pm2`, this file usually already exists; edit it to match:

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

`script` points at the **built** entry. Scaffolded TypeScript projects often emit `src/web.js` after build; if your output path differs, change it to the real file. `instances: 'max'` roughly follows CPU core count; a concrete number (for example `4`) is easier to control. `exec_mode: 'cluster'` is what forks several copies from `instances` and shares the port.

If you do not have a Dockerfile yet, get the existing single-process image running first. Then stop writing `node src/web.js`, and let `pm2-runtime` be the foreground process:

```dockerfile
# Dockerfile
CMD ["./node_modules/.bin/pm2-runtime", "ecosystem.config.mjs"]
```

Local development can still use `pnpm start` or `node --import tsx/esm --watch src/web.ts`, and stay single-process. Production uses `pm2-runtime` in the image. Do not also run `pm2 start` on the host: the container is already PID 1.

After you build and start, check the container logs for more than one listen, then hit the API with curl:

```bash
docker build -t aomex-api .
docker run --rm -p 3000:3000 aomex-api
```

In another terminal:

```bash
curl -s http://localhost:3000/hello
```

It should still return the JSON you saw in single-process. If `CMD` is wrong, or `script` points at a file that does not exist, the container exits immediately, and the logs show the missing entry.

If you pick this path, do not also wrap `clusterListen`, and do not also add orchestrated replicas on the same service (`compose --scale`, extra K8s replicas). Stacked, process count multiplies.

## clusterListen

When you do not want PM2, orchestration, or several systemd copies, and you still want Node’s built-in [cluster](https://nodejs.org/api/cluster.html) on one machine, use `clusterListen` from `@aomex/web`. The primary process only forks and waits for worker signals. Real `listen` runs only in workers. `WebApp.listen` itself does not change; workers still follow the original shutdown path.

Put App creation and `listen` inside the `listen` callback, so the primary does not run business init for nothing. Each worker must listen for `WebApp` `exit` and call `process.exit(code)` itself.

Open `src/web.ts` and replace the original `app.listen(...)` with:

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web'; // [!code --]
import { clusterListen, routers, WebApp } from '@aomex/web'; // [!code ++]
import { logger } from '@/services/logger.service';

const app = new WebApp({ // [!code --]
  logger, // [!code --]
  language: { mode: 'fixed', language: 'en-US' }, // [!code --]
  proxyIP: { mode: 'detect' }, // [!code --]
  mount: [routers('./src/routers')], // [!code --]
}); // [!code --]
app.listen(3000); // [!code --]

clusterListen({ // [!code ++]
  workers: 'max', // [!code ++]
  listen: async () => { // [!code ++]
    const app = new WebApp({ // [!code ++]
      logger, // [!code ++]
      language: { mode: 'fixed', language: 'en-US' }, // [!code ++]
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

`workers: 'max'` uses the machine’s available cores. You can also cap it, for example write `4`. After you start from the project root, the terminal should show several processes (use `ps` to look at Node). Then open the original address in a browser or with curl; the response should match single-process.

When the primary receives `SIGINT` / `SIGTERM`, it tells each worker to disconnect, waits for them to exit (and force-kills on timeout), then exits itself.

By default a worker that **exits unexpectedly is forked again** (`respawn: true`). When local debugging should “stop if one dies”, or production needs a restart cap, put the policy in the same config. `onListening` / `onExit` run only on the primary, which is convenient for logs:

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
      language: { mode: 'fixed', language: 'en-US' },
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

To never auto-restart, write `respawn: false`. Exits caused by a planned shutdown or disconnect are **not** restarted. Only an unexpected crash follows the policy above.

| Option | What it does | Default |
| --- | --- | --- |
| `workers` | Count, or `'max'` | Required |
| `listen` | Called only in workers: create the App and `listen` | Required |
| `respawn` | Whether to fork again after an unexpected worker exit | `true` |
| `respawnDelay` | Milliseconds to wait before forking again | `1000` |
| `maxRespawns` | Cap on unexpected restarts; past the cap the primary exits with code `1` | Unlimited |
| `shutdownTimeout` | How long to wait on shutdown, then force-kill, in milliseconds | `5000` |
| `onListening` / `onExit` | Primary observes worker listen / exit | Omit and these logs are not written |

`shutdownTimeout` should be greater than or equal to WebApp `shutdown.timeout` (default 5 seconds). If it is too short, a slow request is force-killed before it drains.

If you already picked `pm2-runtime` or orchestrated replicas (multi-upstream reverse proxy, several systemd units, Docker, managed cloud, K8s, PaaS), do not also wrap `clusterListen`.

## Start N single-process copies with an orchestrator

Orchestrated replicas means: outside, start N Node processes that **do not nest**, each ordinary single-process `listen`. Scale and rolling deploy belong outside. Your repo entry must not also run `clusterListen` or `pm2-runtime`.

Replicas usually have a reverse proxy in front that fans traffic out. The proxy sits in a **different place** relative to Node, so backend addresses are written differently. Copy the wrong place and you cannot connect, or you always hit one machine.

| Where the proxy sits | How it reaches each replica |
| --- | --- |
| Same-machine bare metal / systemd multi-port | upstream lists `127.0.0.1:3001`, `3002`… by hand |
| Across machines / several VMs | upstream lists each machine `IP:PORT` |
| Compose / Swarm on one network | One `server web:3000;`; Docker DNS resolves the replicas |
| Host Nginx → Node in a container | Prefer putting Nginx on the same Docker network; if it must stay on the host, map each container to a different host port and list those in upstream |
| Kubernetes | Ingress (or cloud load balancer) → Service → Pod; do not hard-code Pod IPs |

Whichever path, WebApp still needs [proxyIP](/en/web/#proxyip) set correctly. Caddy, HAProxy, and Traefik work the same way: location decides whether you fill an IP, a service name, or leave it to a Service.

### Same machine: Nginx splits by port

[Nginx](https://nginx.org/en/docs/) is a common reverse proxy and load balancer. When one machine runs several Node processes, each on a different port, use [upstream](https://nginx.org/en/docs/http/ngx_http_upstream_module.html) to fan requests out.

Start three processes first, on ports 3001, 3002, and 3003. The systemd form is in the next subsection. For a temporary debug you can also open three terminals, set `PORT=3001` in each, and start the entry.

Then write Nginx config (the path depends on the distro; a common one is `/etc/nginx/conf.d/aomex.conf`):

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

After the change, check and reload:

```bash
nginx -t
nginx -s reload
```

`nginx -t` should report syntax is ok. Then request `http://this-machine/` (or the domain you configured); it should hit Node behind. If upstream omits one machine, or Node is not listening on that port, you get occasional 502. Across machines, replace `127.0.0.1` with each machine’s private IP; the `location` block stays the same.

When WebApp sits behind Nginx, set `proxyIP` to trust forwarded headers, and send `X-Forwarded-For`, or logs show IP as `127.0.0.1`.

### systemd multi-unit

[systemd](https://www.freedesktop.org/software/systemd/man/systemd.service.html) manages start-on-boot and services on Linux. A common same-machine multi-process setup is: each instance gets a `PORT`, and Nginx from the previous subsection still sits in front.

Create `/etc/systemd/system/aomex@.service` (`%i` becomes the port you write when you start it):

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

Change `ExecStart` to your real entry. `TimeoutStopSec` must cover the app `shutdown.timeout`. Do **not** also wrap `clusterListen` or `pm2-runtime` here.

Enable three copies:

```bash
systemctl daemon-reload
systemctl enable --now aomex@3001 aomex@3002 aomex@3003
```

`systemctl status aomex@3001` should show active. After all three are up, Nginx can fan traffic to the three. Scaling is starting another unit and updating upstream.

### Compose same stack: one service name

[Docker Compose](https://docs.docker.com/compose/) describes several containers in one file. The image is still **one process, one `app.listen`**. Replica count belongs to Compose or [Swarm](https://docs.docker.com/engine/swarm/). When Nginx and `web` share a compose network, only 80/443 are exposed, and the proxy uses the service name. Docker resolves several replicas of the same service; you do not hand-write `3001` / `3002`.

`compose.yaml` in the project root can look like:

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

`web` should not `publish` a port to the host; it only joins the compose network.

`deploy` is Swarm semantics: `docker stack deploy` is what starts multiple replicas from the file. Ordinary `docker compose up` often ignores `deploy`. If the machine has no Swarm and you only want to try replicas:

```bash
docker compose up --scale web=3 -d
# With Swarm:
# docker stack deploy -c compose.yaml aomex
```

`nginx.conf` in the project root (for Nginx inside the container):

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

Open `http://localhost/` in a browser; you should see the app response. `docker compose ps` should show 3 `web` containers.

Open-source Nginx by default resolves hostnames at **start / reload** and caches them. If replicas are already up and Nginx starts after (`depends_on: web`), the config above can round-robin. If you later `scale` replicas up or down, you need `nginx -s reload` (or restart the Nginx container) so it resolves again. Without a reload, the backend list stays old.

If you want scale changes to follow without a reload, use Docker’s built-in DNS (`resolver 127.0.0.11`) plus a variable-form `proxy_pass`. Most same-stack deploys are fine with upstream + reload after scale. Gateways with Docker discovery, such as Traefik and Caddy, often do not need a manual reload when you scale.

### Host Nginx talking to Node in containers

When Nginx is installed on the host and Node runs in containers, the host cannot use the compose service name `web` by default. The simpler path is still putting Nginx in the same stack (previous subsection). If you must use host Nginx:

1. Map **a different host port** for each container (for example `3001:3000`, `3002:3000`), then write `127.0.0.1:3001` in upstream. This is the same pattern as “same machine, ports by hand”.
2. Do not expect one `ports: ["3000:3000"]` plus `--scale web=3` to become three distinguishable host ports under ordinary Compose.

If you attach host Nginx to the app’s Docker network, you can switch back to `server web:3000`, which is the same as a shared stack.

### Kubernetes: Ingress points at a Service

[Kubernetes](https://kubernetes.io/) uses a [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) to keep N Pods. The Pod is still single-process. Traffic goes Ingress (or cloud load balancer) → [Service](https://kubernetes.io/docs/concepts/services-networking/service/) → Pod. In Ingress you only fill the Service name. Do not write Pod IPs into config.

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

Replace `your-registry/aomex-web:latest` with your image. After you apply:

```bash
kubectl get pods -l app=aomex-web
```

You should see 3 Running. Probes and `terminationGracePeriodSeconds` must be greater than (or at least cover) the app `shutdown.timeout`, or the orchestrator force-kills first. [HPA](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) adds or removes `replicas` from CPU or custom metrics; app code and the Ingress backend name stay the same.

Change Ingress `ingressClassName` to the controller your cluster actually runs. Without Ingress, you can first verify with `kubectl port-forward` or a LoadBalancer Service.

Managed container services (ECS / Fargate, Cloud Run, Azure Container Apps, Alibaba Cloud ACK / SAE, and similar) put replicas, rolling, probes, and the public load balancer in a console: you still ship a **single-process image**, and scale plus the public entry belong to the platform. Schedulers such as Nomad use the same “task replicas × single process” model.

If you picked orchestrated replicas, the image entry must not also run `clusterListen` or `pm2-runtime`. Shutdown should handle `SIGTERM` and [graceful shutdown](/en/web/#shutdown).

## PaaS scales by instance count

Fly.io Machines, Render, Heroku, and similar scale by “instance count”, which is also orchestrated replicas. The platform starts several processes for you and distributes traffic. Keep the repo entry as single-process `listen`, and change the count with the platform docs’ scale / instances config. Do not also stack `pm2-runtime` or `clusterListen`.

Switching rate limits and cache to shared storage is on [Rate limiting](/en/web/security/rate-limit) and [Cache](/en/core/cache). `listen` / `shutdown` / `proxyIP` are on [Web app entry](/en/web/).
