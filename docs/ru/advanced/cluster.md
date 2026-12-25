---
outline: deep
---

# Несколько процессов и масштабирование

Когда одного процесса Node не хватает, чтобы загрузить все ядра или выдержать больший QPS, запускают **несколько экземпляров**. Способов три — **выберите ровно один**. Комбинации перемножают число процессов (например `pm2-runtime` плюс `clusterListen`, или K8s `replicas` поверх сервиса, где уже крутится PM2 cluster):

| Вариант             | Кто делает fork / поднимает копии                                                                                         | Entry приложения                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **`pm2-runtime`**   | PM2 в контейнере fork’ает по `instances`                                                                                  | Обычный single-process `listen` (`CMD` образа — `pm2-runtime`)                                                         |
| **`clusterListen`** | Встроенный `cluster` Node в приложении                                                                                    | Entry становится `clusterListen({ listen })` — **без** другого менеджера процессов                                     |
| **replicas**        | Compose / K8s / managed / PaaS / несколько upstream за прокси / несколько unit systemd… поднимают N независимых процессов | Каждая копия — обычный single-process `listen`; в образе / unit **не** запускать ещё `pm2-runtime` или `clusterListen` |

Два уровня:

| Уровень                           | За что отвечает                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Кто держит процессы / реплики** | Тот из трёх вариантов, который выбрали: сколько поднять, перезапуск, rolling deploy                          |
| **Что писать в entry**            | replicas или `pm2-runtime`: **в одном процессе один `app.listen`**; только `clusterListen` оборачивает entry |

In-memory rate limit, memory-кэш и Map в процессе **не** разделяются между процессами. При нескольких репликах счётчики и session — во внешнее хранилище (Redis и т.д.), см. [rate limit](/ru/web/security/rate-limit) и [кэш](/ru/core/cache).

## Как выбрать

| Способ                           | Когда уместен                                                                                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`pm2-runtime` (в контейнере)** | Уже в контейнерах; нужны **несколько процессов в одном контейнере** (cluster) как PID 1                                                                                                            |
| **`clusterListen`**              | Одна машина / VM, встроенный `cluster` Node, без внешнего менеджера                                                                                                                                |
| **replicas**                     | Горизонтально N одиночных процессов: Compose `scale` / Swarm, K8s `replicas` / HPA, managed-реплики, число инстансов PaaS; на bare metal — несколько upstream за прокси или несколько unit systemd |

Ниже — по сценариям. Все формы replicas — одно правило (entry в один процесс, масштаб снаружи). Кнопки «реплики / instances» в облачных консолях по вендорам не повторяем.

## Entry в один процесс (общий для replicas и pm2-runtime)

Выбрали **replicas** или **`pm2-runtime`** — в entry обычный single-process listen. `CMD` образа, `ExecStart` в systemd и каждый Node за прокси указывают на этот файл (`pm2-runtime` тоже запускает его, fork только внутри контейнера). Если выбрали `clusterListen` — пишите entry из того раздела, не смешивая с этим голым `listen`:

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

Остановку согласуйте с [graceful shutdown](/ru/web/#shutdown): оркестратор или менеджер шлёт `SIGTERM`, приложение сливает соединения, срабатывает `exit` — в entry вызывайте `process.exit(code)`.

## pm2-runtime (в контейнере)

Из трёх вариантов — этот: уже в контейнерах и нужно **несколько процессов Node в одном контейнере** (загрузить ядра) — берите **`pm2-runtime`**. Он рассчитан на foreground PID 1 (`SIGTERM`, жизнь контейнера). Entry приложения — тот же single-process `listen`; число инстансов — в `ecosystem.config.mjs`. Скаффолд `--cluster=pm2` генерирует этот файл и `CMD` в Dockerfile.

```js
// ecosystem.config.mjs
export const apps = [
  {
    name: 'api',
    script: 'src/web.js',
    instances: 'max', // или число, например 4
    exec_mode: 'cluster',
    node_args: '--config-file=node.config.json --env-file-if-exists=.env',
  },
];
```

```dockerfile
# Dockerfile: PID 1 внутри контейнера; не делайте pm2 start на хосте
CMD ["./node_modules/.bin/pm2-runtime", "ecosystem.config.mjs"]
```

Зависимость `pm2` (даёт `pm2-runtime`). `instances: 'max'` — примерно по CPU; явное число предсказуемее. Выбрав этот путь, **не** накладывайте `clusterListen` и **не** добавляйте replicas (`compose --scale` / несколько реплик K8s) для того же сервиса — из трёх только один; иначе число процессов перемножится. Локально можно single-process `node src/web.ts`; в проде — `pm2-runtime` в образе.

## clusterListen

Из трёх вариантов — этот: без `pm2-runtime` и без оркестрации / нескольких unit systemd, но на одной машине нужен встроенный `cluster` Node — `clusterListen` из `@aomex/web`: primary только `fork` и сигналы, **`listen` только в worker**. Сам `WebApp.listen` не меняется, в worker — прежняя цепочка shutdown.

Сборку App и `listen` поместите в callback `listen`, чтобы primary не гонял бизнес-инициализацию зря. **Каждый worker** слушает `exit` у `WebApp` и сам вызывает `process.exit(code)` (фреймворк процесс не завершает):

```typescript
import { clusterListen, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

clusterListen({
  // [!code focus:18]
  workers: 'max', // или число, например 4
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

`workers: 'max'` — `os.availableParallelism()`; можно `Math.min(4, availableParallelism())` для потолка. primary на `SIGINT` / `SIGTERM` делает `disconnect` worker'ам, ждёт выхода (по таймауту `SIGKILL`), затем `process.exit`.

При неожиданном падении worker по умолчанию снова `fork` (`respawn: true`). Для отладки «упал — и стоим» или лимита рестартов в проде задайте политику в той же конфигурации. `onListening` / `onExit` выполняются только на **primary** — удобно для логов:

```typescript
clusterListen({
  // [!code focus:14]
  workers: 4,
  respawn: true,
  respawnDelay: 2_000, // мс перед повторным fork; по умолчанию 1000
  maxRespawns: 10, // лимит неожиданных рестартов; при превышении primary выходит с кодом 1. Без поля — без лимита
  shutdownTimeout: 10_000, // ожидание shutdown до принудительного kill; по умолчанию 5000; лучше ≥ WebApp shutdown.timeout
  onListening: (worker, address) => {
    logger.info(`worker ${worker.process.pid} listening ${address.port}`);
  },
  onExit: (worker, code, signal) => {
    logger.warn(`worker ${worker.process.pid} exit code=${code} signal=${signal}`);
  },
  listen: async () => {
    const app = new WebApp({
      logger,
      language: { mode: 'fixed', language: 'ru-RU' },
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

Без авто-рестарта: `respawn: false`. Штатное выключение и выход после `disconnect` **не** respawn; только неожиданные падения следуют политике выше.

| Опция                    | Назначение                                                             | По умолчанию                           |
| ------------------------ | ---------------------------------------------------------------------- | -------------------------------------- |
| `workers`                | число или `'max'`                                                      | (обязательно)                          |
| `listen`                 | вызывается **только в worker**: собрать App и `listen`                 | (обязательно)                          |
| `respawn`                | fork снова после неожиданного падения worker                           | `true`                                 |
| `respawnDelay`           | пауза перед повторным fork (мс)                                        | `1000`                                 |
| `maxRespawns`            | лимит «случайных» подъёмов; при превышении primary выходит с кодом `1` | без лимита                             |
| `shutdownTimeout`        | сколько ждать остановки, затем kill                                    | `5000` (как `shutdown.timeout` WebApp) |
| `onListening` / `onExit` | на primary наблюдать listen / выход worker                             | —                                      |

::: warning
Из трёх — один: уже выбрали `pm2-runtime` или replicas (прокси с несколькими инстансами, несколько unit systemd, Docker / managed / K8s / PaaS) — **`clusterListen` не добавляйте**. Плановый shutdown и выход из‑за `disconnect` не respawn'ятся; только неожиданный краш — по политике выше.
:::

## Куда ставить Nginx (replicas)

Выбрали **replicas** — перед копиями обычно ещё один reverse proxy (Nginx / Caddy / HAProxy…), который раздаёт трафик. **Где** он стоит относительно Node, меняет запись upstream / бэкендов: неверное место — нет соединения или бьёт только в один инстанс.

Сначала таблица, потом копируйте блоки ниже:

| Где стоит Nginx (прокси) | Как достучаться до реплик |
| ------------------------ | ------------------------- |
| **Та же машина** bare metal / несколько портов systemd | upstream вручную `127.0.0.1:3001`, `3002`… |
| **Несколько машин** / VM | в upstream каждый `IP:PORT` |
| **Compose / Swarm один стек** | одна строка `server web:3000;`; Docker DNS отдаёт IP всех реплик |
| **Хост** Nginx → Node **в контейнерах** | лучше завести Nginx в ту же Docker-сеть (строка выше); если остаётся на хосте — у каждого контейнера **свой** host-порт в publish и список в upstream (с `--scale` неудобно; один стек проще) |
| **Kubernetes** | Ingress (или облачный LB) → **Service** → Pod; Pod IP **не** писать руками |

В любом варианте настройте [proxyIP](/ru/web/) у WebApp, иначе ключи rate limit и аудит увидят адрес прокси. Caddy / HAProxy / Traefik — та же логика: место решает «список IP, имя сервиса или объект Service».

### Одна машина: порты вручную

Bare metal или несколько unit systemd: у каждого Node свой `PORT`. Nginx на той же машине — перечислите локальные порты в upstream.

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

Масштаб = больше процессов и правка upstream; health check и drain — на прокси или в скрипте выката. На нескольких машинах замените `127.0.0.1` на private IP; блок `location` тот же.

Несколько unit systemd — типичная схема на одной машине (автозапуск, journal), у каждого свой `PORT`, спереди тот же Nginx:

```ini
# фрагмент /etc/systemd/system/aomex@.service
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

`TimeoutStopSec` должен перекрывать `shutdown.timeout` приложения. В **`ExecStart` не вкладывайте** `clusterListen` или `pm2-runtime`.

### Compose один стек: одно имя сервиса

В образе по-прежнему **один процесс, один `app.listen`**; число реплик — у Compose / Swarm. Nginx в **той же compose-сети**, что и `web`: наружу только 80/443, прокси по имени сервиса — DNS Docker резолвит **все реплики одноимённого сервиса**, **без** ручных `3001`/`3002`/`3003`.

```yaml
# compose.yaml
services:
  web:
    build: .
    environment:
      PORT: '3000'
    # наружу не publish; только сеть compose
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
# без Swarm локально, быстрый тест реплик:
# docker compose up --scale web=3 -d
```

`deploy` — семантика Swarm: много реплик из файла поднимает `docker stack deploy` (или совместимые инструменты). Обычный `docker compose up` часто **игнорирует** `deploy`; для пробы — `--scale web=3`.

```nginx
# nginx.conf (та же сеть, что у web)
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

OSS Nginx по умолчанию резолвит имена при **старте / reload** и кэширует. Если Nginx поднимается после реплик (`depends_on: web`), round-robin работает. После `scale` нужен **`nginx -s reload`** (или рестарт контейнера Nginx), иначе список peer устареет.

Чтобы после scale **без reload** подхватывать адреса — DNS Docker (`resolver 127.0.0.11`) и `proxy_pass` через переменную (`set $upstream web; proxy_pass http://$upstream:3000;`) с периодом `valid`. Для многих стеков хватает upstream + reload после scale.

Traefik / Caddy с Docker provider часто находят реплики по labels без ручного reload.

### Хост Nginx → Node в контейнерах

Nginx на хосте, Node в контейнерах: хост по умолчанию **не** резолвит имя сервиса compose `web`. Проще завести Nginx в тот же стек (предыдущий подраздел). Если пакет обязан остаться на хосте:

1. У каждого контейнера **свой** host-порт (`3001:3000`, `3002:3000`…) и в upstream `127.0.0.1:3001`… — как «одна машина: порты вручную».
2. Не ждите, что одна строка `ports: ["3000:3000"]` плюс `--scale web=3` в обычном Compose даст три различимых host-порта; ingress Swarm — другая, более тяжёлая схема.

`docker network connect` хостового Nginx в сеть приложения — снова можно `server web:3000`, как в одном стеке.

### Kubernetes: Ingress → Service

Тоже **replicas**: в Pod один процесс, число реплик у Deployment. Путь трафика: **Ingress (или облачный LB) → Service → Endpoints (Pod)**. В Ingress только имя Service — Pod IP в Nginx **не** пишите.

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
# с ingress-nginx: бэкенд — только Service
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

Пробы и `terminationGracePeriodSeconds` должны быть больше (или как минимум покрывать) `shutdown.timeout`, иначе оркестратор убьёт раньше. HPA меняет `replicas` по CPU / своим метрикам; код приложения и имя бэкенда Ingress не трогают.

Managed-контейнеры (ECS/Fargate, Cloud Run, Container Apps, ACK/SAE и т.д.) забирают реплики, rollout, пробы и входной LB в консоль или Terraform: вы поставляете **образ с одним процессом**, scale и публикацию — платформе. Nomad и аналоги — та же модель «реплики job × одна задача-процесс».

Выбрали replicas — в entry образа **не** запускайте ещё `clusterListen` или `pm2-runtime`. Остановка — `SIGTERM` и [graceful shutdown](/ru/web/#shutdown).

## Горизонтальный scale PaaS

Тоже **replicas**: Fly.io Machines, Render, Heroku dynos расширяют по «числу инстансов». Платформа поднимает процессы и раздаёт трафик; в репозитории — single listen, количество — в scale / instances документации платформы; не накладывайте `pm2-runtime` или `clusterListen`.

## Дальше

- [Точка входа приложения](/ru/web/): `listen` / `shutdown` / proxyIP
- [Rate limit](/ru/web/security/rate-limit): при репликах — общий store
- [Кэш](/ru/core/cache): session и Redis-адаптер
