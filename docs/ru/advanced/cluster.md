---
outline: deep
---

# Несколько процессов и масштабирование

Node на одной машине по умолчанию крутит **один процесс** и обычно загружает только одно ядро CPU. Когда интерфейсов больше, а ядра простаивают, нужно одновременно запустить несколько копий Node. Способов масштабирования три, **выбирайте ровно один**. Если сложить их, число процессов перемножится: например в контейнере уже `pm2-runtime` поднял 4 процесса, снаружи ещё `--scale` на 3 контейнера — фактически 12 процессов, порты, память и соединения с базой разъедутся.

Первое масштабирование: сначала убедитесь, что текущий вход — обычный `app.listen(...)` и сервис поднимается в одном процессе. Как писать вход — [вход Web-приложения](/ru/web/). Затем выберите путь из таблицы и доведите соответствующий раздел этой страницы.

| Что выбираете | Кто поднимает несколько процессов | Что писать во входе приложения |
| --- | --- | --- |
| [`pm2-runtime`](#в-контейнере-запустить-несколько-процессов-через-pm2-runtime) | [PM2](https://pm2.keymetrics.io/) в контейнере форкает по конфигурации | По-прежнему однопроцессный `listen`; `CMD` образа переключается на `pm2-runtime` |
| [`clusterListen`](#clusterlisten) | Встроенный [cluster](https://nodejs.org/api/cluster.html) Node в приложении | Вход становится `clusterListen({ listen })`, снаружи больше не оборачивайте менеджером процессов |
| [Реплики оркестратора](#поднять-несколько-однопроцессных-копий-оркестратором) | [Docker Compose](https://docs.docker.com/compose/), [Kubernetes](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/), облачный managed, [Nginx](https://nginx.org/en/docs/) спереди | Каждая копия — обычный однопроцессный `listen`; в образе больше не запускайте `pm2-runtime` или `clusterListen` |

Два уровня сначала разделите:

- **Кто держит процессы / реплики**: сколько поднять, поднять после падения, rolling-публикация — выбранной стороне.
- **Что писать во входе приложения**: если выбрали реплики или `pm2-runtime`, в одном процессе `app.listen` один раз; только `clusterListen` оборачивает вход.

Лимит в памяти, memory-кэш, Map в процессе **не** делятся между процессами. При нескольких процессах счётчики и session нужно вынести во внешнее хранилище вроде Redis, см. [ограничение запросов](/ru/web/security/rate-limit), [кэш](/ru/core/cache).

## Сначала выбрать путь

| Способ | Когда уместен |
| --- | --- |
| `pm2-runtime` (в контейнере) | Уже упаковали в [Docker](https://docs.docker.com/) и хотите **в одном контейнере** крутить несколько копий Node, чтобы загрузить ядра этой машины |
| `clusterListen` | Одна машина или виртуалка, PM2 ставить не хотите, берёте встроенный `cluster` Node |
| Реплики оркестратора | Горизонтально N однопроцессных копий: Compose `scale`, K8s `replicas`, реплики managed; на голом железе — несколько портов за Nginx или несколько unit systemd |

Локальная разработка может остаться однопроцессной. В проде переключайтесь по таблице. При создании проекта скаффолд `--cluster=pm2` генерирует конфигурацию PM2 и Dockerfile; `--cluster=cluster-listen` меняет вход. По умолчанию один процесс.

## Общий вход для реплик оркестратора и pm2-runtime

Если выбрали реплики оркестратора или `pm2-runtime`, `src/web.ts` остаётся обычным однопроцессным listen. `CMD` образа, `ExecStart` systemd, каждый Node за Nginx — достаточно этой копии. `pm2-runtime` тоже запускает этот вход, только PM2 в контейнере форкает несколько копий. Если выбрали `clusterListen`, берите следующий раздел и не смешивайте с этим голым `listen`.

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.http({ keepAliveTimeout: 65_000 }).listen(process.env.PORT || 3000);
```

Когда спереди Nginx, keep-alive у Node часто чуть длиннее прокси, см. [вход Web-приложения](/ru/web/). Когда оркестратор или менеджер процессов шлёт `SIGTERM`, приложение дренирует соединения, см. [shutdown](/ru/web/#shutdown). Каждая копия, которую поднимает `pm2-runtime` или оркестратор, — этот однопроцессный вход, ещё один слой `clusterListen` не нужен.

`proxyIP` нужно настроить верно. Если спереди один слой обратного прокси, ключ лимита и журнал аудита иначе увидят адрес прокси, а не клиента, см. [proxyIP](/ru/web/#proxyip).

## В контейнере запустить несколько процессов через pm2-runtime

[PM2](https://pm2.keymetrics.io/) — менеджер процессов Node. В контейнере берите его передний режим [`pm2-runtime`](https://pm2.keymetrics.io/docs/usage/docker-pm2-nodejs/): он подходит как PID 1, принимает `SIGTERM` и живёт вместе с контейнером. Кластерный режим — [Cluster Mode](https://pm2.keymetrics.io/docs/usage/cluster-mode/).

Когда идти этим путём: уже в контейнерах и хотите несколько копий Node в одном контейнере. Бизнес-вход по-прежнему однопроцессный `listen` из предыдущего раздела. Число экземпляров пишется в `ecosystem.config.mjs`.

В **корне проекта** установите PM2 (в пакете есть `pm2-runtime`):

```bash
pnpm add pm2
```

В корне проекта создайте `ecosystem.config.mjs`. Если скаффолд был с `--cluster=pm2`, файл обычно уже есть — сверьте и поправьте:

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

`script` указывает на вход **после сборки**. У TypeScript-скаффолда после сборки часто `src/web.js`; если путь артефакта другой, поправьте под фактический файл. `instances: 'max'` примерно по числу ядер CPU; конкретное число (например `4`) проще контролировать. Только `exec_mode: 'cluster'` форкает несколько копий по `instances` и делит порт.

Если Dockerfile ещё нет, сначала доведите текущий однопроцессный образ. Затем не пишите `node src/web.js`, а сделайте `pm2-runtime` передним процессом:

```dockerfile
# Dockerfile
CMD ["./node_modules/.bin/pm2-runtime", "ecosystem.config.mjs"]
```

Локальная разработка по-прежнему может идти через `pnpm start` или `node --import tsx/esm --watch src/web.ts`, одним процессом. Прод — `pm2-runtime` в образе. Не выполняйте на хосте ещё и `pm2 start`: контейнер уже крутится как PID 1.

После сборки и старта посмотрите в логах контейнера, появились ли несколько слушателей, затем дерните интерфейс curl:

```bash
docker build -t aomex-api .
docker run --rm -p 3000:3000 aomex-api
```

Откройте другой терминал:

```bash
curl -s http://localhost:3000/hello
```

Должен вернуться тот же JSON, что и при одном процессе. Если `CMD` написан неверно или `script` указывает на несуществующий файл, контейнер сразу выйдет, в логе будет видно, что вход не найден.

Выбрали этот путь — не оборачивайте ещё `clusterListen` и не поднимайте тому же сервису реплики оркестратора (`compose --scale`, несколько реплик K8s). Если сложить, число процессов перемножится.

## clusterListen

Не хотите ставить PM2, не используете оркестратор или несколько копий systemd, но на одной машине нужен встроенный [cluster](https://nodejs.org/api/cluster.html) Node — берите `clusterListen` из `@aomex/web`. Главный процесс (primary) только форкает и принимает сигналы рабочих процессов; настоящий `listen` крутится только в worker. Сам `WebApp.listen` менять не нужно, в worker по-прежнему та же цепочка остановки.

Сборку App и `listen` положите в колбэк `listen`, чтобы главный процесс зря не гонял бизнес-инициализацию. Каждый worker должен слушать `exit` у `WebApp` и сам вызывать `process.exit(code)`.

Откройте `src/web.ts` и замените прежний `app.listen(...)` на:

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web'; // [!code --]
import { clusterListen, routers, WebApp } from '@aomex/web'; // [!code ++]
import { logger } from '@/services/logger.service';

const app = new WebApp({ // [!code --]
  logger, // [!code --]
  language: { mode: 'fixed', language: 'ru-RU' }, // [!code --]
  proxyIP: { mode: 'detect' }, // [!code --]
  mount: [routers('./src/routers')], // [!code --]
}); // [!code --]
app.listen(3000); // [!code --]

clusterListen({ // [!code ++]
  workers: 'max', // [!code ++]
  listen: async () => { // [!code ++]
    const app = new WebApp({ // [!code ++]
      logger, // [!code ++]
      language: { mode: 'fixed', language: 'ru-RU' }, // [!code ++]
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

`workers: 'max'` берёт доступные ядра машины; можно сразу ограничить, например написать `4`. После старта из корня проекта в терминале должны быть видны несколько процессов (можно посмотреть Node через `ps`). Затем браузером или curl зайдите на прежний адрес — ответ должен совпасть с однопроцессным.

Когда главный процесс получает `SIGINT` / `SIGTERM`, он просит каждый worker отключиться, ждёт их выхода (по таймауту убивает принудительно) и затем выходит сам.

По умолчанию worker **после неожиданного выхода снова форкается** (`respawn: true`). Если при локальной отладке «упал один — стоп» или в проде нужно ограничить число подъёмов, стратегию пишите в ту же конфигурацию. `onListening` / `onExit` крутятся только на главном процессе — удобно логировать:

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
      language: { mode: 'fixed', language: 'ru-RU' },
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

Если автоподъём совсем не нужен, пишите `respawn: false`. Выход из-за штатной остановки или разрыва **не** поднимается снова; поднимается только неожиданное падение, по стратегии выше.

| Опция | Что делает | По умолчанию |
| --- | --- | --- |
| `workers` | Число или `'max'` | Обязательно |
| `listen` | Вызывается только в worker: собрать App и `listen` | Обязательно |
| `respawn` | Форкать ли снова после неожиданного выхода worker | `true` |
| `respawnDelay` | Сколько миллисекунд ждать перед повторным fork | `1000` |
| `maxRespawns` | Потолок неожиданных подъёмов; сверх лимита главный процесс выходит с кодом `1` | Без ограничения |
| `shutdownTimeout` | Сколько ждать при остановке; по таймауту принудительно, в миллисекундах | `5000` |
| `onListening` / `onExit` | На главном процессе наблюдать listen / выход worker | Если не писать, этих логов не будет |

`shutdownTimeout` лучше не меньше `shutdown.timeout` у WebApp (по умолчанию 5 секунд). Слишком коротко — медленный запрос ещё не сдренирован, а процесс уже убит.

Если уже выбрали `pm2-runtime` или реплики оркестратора (несколько экземпляров за прокси, несколько unit systemd, Docker, облачный managed, K8s, PaaS), не оборачивайте ещё `clusterListen`.

## Поднять несколько однопроцессных копий оркестратором

Реплики оркестратора значат: снаружи поднимают N **не вложенных** копий Node, каждая — обычный однопроцессный `listen`. Масштаб и rolling отдайте наружу. Вход репозитория больше не должен запускать `clusterListen` или `pm2-runtime`.

Перед репликами обычно ещё слой обратного прокси, который раздаёт трафик. От того, **где стоит** прокси относительно Node, зависит запись адреса бэкенда. Скопировали не ту позицию — не соединится или всегда будет бить в одну машину.

| Где прокси | Как достучаться до реплик |
| --- | --- |
| Та же машина, голое железо / systemd, несколько портов | В upstream вручную `127.0.0.1:3001`, `3002`… |
| Между машинами / несколько виртуалок | В upstream `IP:PORT` каждой машины |
| Compose / Swarm в одной сети | Одна строка `server web:3000;`, Docker DNS разберёт несколько реплик |
| Nginx на хосте → Node в контейнере | Лучше положить Nginx в ту же Docker-сеть; если обязан остаться на хосте — каждому контейнеру свой порт хоста и вручную в upstream |
| Kubernetes | Ingress (или облачный балансировщик) → Service → Pod; IP Pod в конфиг не пишите |

В любом варианте WebApp должен верно настроить [proxyIP](/ru/web/#proxyip). Caddy, HAProxy, Traefik — та же логика: позиция решает, писать IP, имя сервиса или отдать Service.

### Та же машина: Nginx делит по портам

[Nginx](https://nginx.org/en/docs/) — частый обратный прокси и балансировщик. На одной машине несколько Node, каждый слушает свой порт — через [upstream](https://nginx.org/en/docs/http/ngx_http_upstream_module.html) раздайте запросы.

Сначала поднимите три процесса на портах 3001, 3002, 3003. Запись systemd — в следующем подразделе; для временной отладки можно открыть три терминала, в каждом выставить `PORT=3001` и запустить вход.

Затем напишите конфигурацию Nginx (путь зависит от дистрибутива, часто `/etc/nginx/conf.d/aomex.conf`):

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

После правки проверьте и перезагрузите:

```bash
nginx -t
nginx -s reload
```

`nginx -t` должен показать syntax is ok. Затем запросите `http://эта-машина/` (или ваш домен) — трафик должен дойти до Node сзади. Если в upstream забыли одну машину или Node не слушает этот порт, иногда будет 502. Между машинами замените `127.0.0.1` на внутренний IP каждой, блок `location` не меняйте.

Когда перед WebApp стоит Nginx, настройте `proxyIP` так, чтобы он узнавал заголовки проброса, и передавайте `X-Forwarded-For`, иначе IP в логах станет `127.0.0.1`.

### Несколько unit systemd

[systemd](https://www.freedesktop.org/software/systemd/man/systemd.service.html) на Linux отвечает за автозапуск и службы. Частая схема нескольких процессов на одной машине: у каждого экземпляра свой `PORT`, спереди тот же Nginx из предыдущего подраздела.

Создайте `/etc/systemd/system/aomex@.service` (`%i` станет портом, который вы укажете при старте):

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

`ExecStart` поправьте под фактический вход. `TimeoutStopSec` должен покрыть `shutdown.timeout` приложения. Здесь **не** оборачивайте `clusterListen` или `pm2-runtime`.

Включите три копии:

```bash
systemctl daemon-reload
systemctl enable --now aomex@3001 aomex@3002 aomex@3003
```

`systemctl status aomex@3001` должен показать active. Когда поднялись все три, Nginx сможет раздать трафик на три. Масштаб — ещё один unit и правка upstream.

### Compose в одном стеке: одно имя сервиса

[Docker Compose](https://docs.docker.com/compose/) описывает несколько контейнеров одним файлом. В образе по-прежнему **один процесс, один `app.listen`**, число реплик отдайте Compose или [Swarm](https://docs.docker.com/engine/swarm/). Когда Nginx и `web` в одной сети compose, наружу открыты только 80/443, в прокси пишут имя сервиса. Docker сам разберёт несколько реплик одноимённого сервиса, `3001` / `3002` вручную писать не нужно.

`compose.yaml` в корне проекта можно записать так:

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

`web` не должен `publish` порт наружу, только в сеть compose.

`deploy` — семантика Swarm: несколько реплик по файлу поднимает только `docker stack deploy`. Обычный `docker compose up` часто игнорирует `deploy`. Если Swarm нет, а реплики хотите попробовать временно:

```bash
docker compose up --scale web=3 -d
# если есть Swarm:
# docker stack deploy -c compose.yaml aomex
```

`nginx.conf` в корне проекта (для Nginx в контейнере):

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

Откройте в браузере `http://localhost/` — должен быть ответ приложения. В `docker compose ps` у `web` должно быть 3 контейнера.

Открытый Nginx по умолчанию разбирает имя хоста **при старте / reload** и кэширует. Если Nginx стартует уже после реплик (`depends_on: web`), выше уже можно крутить по кругу. Если потом снова `scale` и число реплик изменилось, нужен `nginx -s reload` (или перезапуск контейнера Nginx), чтобы снова разобрать имена; без reload список бэкендов останется старым.

Если после масштаба хотите обходиться без reload, используйте встроенный DNS Docker (`resolver 127.0.0.11`) и `proxy_pass` с переменной. Для большинства деплоев в одном стеке хватает upstream + reload после масштаба. Шлюзы вроде Traefik, Caddy с Docker-discovery при масштабе часто не требуют ручного reload.

### Nginx на хосте к Node в контейнере

Если Nginx стоит на хосте, а Node крутится в контейнере, хост по умолчанию не видит имя сервиса compose `web`. Проще по-прежнему положить Nginx в тот же стек (предыдущий подраздел). Если обязан остаться Nginx на хосте:

1. Каждому контейнеру сопоставьте **свой порт хоста** (например `3001:3000`, `3002:3000`), в upstream снова пишите `127.0.0.1:3001`. Это та же схема, что «на той же машине порты вручную».
2. Не рассчитывайте, что одна строка `ports: ["3000:3000"]` плюс `--scale web=3` в обычном Compose сама превратится в три различимых порта хоста.

Если повесить Nginx хоста в Docker-сеть приложения, можно вернуться к `server web:3000` — это то же, что один стек.

### Kubernetes: Ingress указывает на Service

[Kubernetes](https://kubernetes.io/) через [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) держит N Pod. В Pod по-прежнему один процесс. Путь трафика: Ingress (или облачный балансировщик) → [Service](https://kubernetes.io/docs/concepts/services-networking/service/) → Pod. В Ingress пишите только имя Service, IP Pod в конфигурацию не кладите.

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

Замените `your-registry/aomex-web:latest` на свой образ. После apply:

```bash
kubectl get pods -l app=aomex-web
```

Должно быть 3 Running. Пробы и `terminationGracePeriodSeconds` должны быть больше (или хотя бы покрывать) `shutdown.timeout` приложения, иначе оркестратор убьёт раньше. [HPA](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) меняет `replicas` по CPU или своим метрикам; код приложения и имя бэкенда Ingress менять не нужно.

`ingressClassName` у Ingress поправьте под фактический контроллер кластера. Если Ingress нет, можно сначала проверить через `kubectl port-forward` или Service типа LoadBalancer.

Управляемые контейнерные сервисы (ECS / Fargate, Cloud Run, Azure Container Apps, Alibaba Cloud ACK / SAE и т.д.) собирают реплики, rolling, пробы и входной балансировщик в консоли: вы по-прежнему отдаёте **однопроцессный образ**, масштаб и внешний вход — платформе. У планировщиков вроде Nomad та же модель «реплики задачи × один процесс».

Выбрали реплики оркестратора — вход образа больше не должен запускать `clusterListen` или `pm2-runtime`. Остановка стыкуется с `SIGTERM` и [аккуратной остановкой](/ru/web/#shutdown).

## PaaS масштабирует по числу экземпляров

Fly.io Machines, Render, Heroku и похожие масштабируют «числом экземпляров» — это тоже реплики оркестратора. Платформа сама поднимает несколько процессов и раздаёт трафик. Вход репозитория остаётся однопроцессным `listen`, число меняйте конфигурацией scale / instances из документации платформы, не наслаивайте `pm2-runtime` или `clusterListen`.

Детали замены лимита и кэша на общее хранилище — [ограничение запросов](/ru/web/security/rate-limit), [кэш](/ru/core/cache). `listen` / `shutdown` / `proxyIP` — [вход Web-приложения](/ru/web/).
