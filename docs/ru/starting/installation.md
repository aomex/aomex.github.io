---
outline: deep
---

# Быстрая установка

С нуля поднимаете рабочий проект aomex: HTTP доступен, в терминале тоже можно гонять команды. Скаффолд уже кладёт обязательные logger / language / shutdown — проще, чем собирать с пустых рук. Нужен **Node.js `>=26.13.0`**.

Какой командой запустите — тот пакетный менеджер и подтянется (можно перекрыть `--pm`).

```bash
pnpm create aomex
yarn create aomex
npm create aomex
```

По подсказкам выберите ORM, аутентификацию, middleware и т.д.; после генерации зайдите в каталог и стартуйте:

```bash
cd <project>
pnpm start   # или yarn start / npm start
```

В корне сгенерированного проекта есть `AGENTS.md` → `aomex.md` — для расширения кода ИИ по соглашениям.

После старта откройте в браузере health-check или главную (порт — в `PORT` шаблона). В терминале (скрипт `aomex` в `package.json` указывает на `@aomex/console/bin`, см. [вход Console](/ru/console/)):

```bash
pnpm aomex -h
```

## Неинтерактивные параметры

Все опции можно задать CLI-аргументами и пропустить вопросы (удобно для скриптов / CI). Не переданные пункты по-прежнему спросят интерактивно.

| Параметр | Описание | Пример |
| --- | --- | --- |
| `--project` | имя каталога проекта | `--project=my-api` |
| `--node` | версия Node (без аргумента — интерактивный выбор LTS, ≥26.13.0) | `--node=26.13.0` |
| `--pm` | пакетный менеджер (по умолчанию как у create) | `--pm=pnpm` \| `yarn` \| `npm` |
| `--orm` | ORM | `--orm=prisma` \| `drizzle` \| `mongoose` \| `none` |
| `--db` | БД (`--orm=prisma` или `--orm=drizzle`; у Drizzle только mysql / postgresql / sqlite) | `--db=mysql` \| `postgresql` \| … |
| `--auth` | стратегии аутентификации, через запятую; `none` — без | `--auth=bearer,jwt` \| `--auth=none` |
| `--web-plugins` | опциональный Web middleware (`cors` / `etag` / `helmet` / `response-time` ставятся всегда) | `--web-plugins=access-log,async-trace` |
| `--docs` | UI документации | `--docs=swagger` \| `redoc` \| `scalar` \| `none` |
| `--logger` | выходы логов, через запятую | `--logger=console,file` |
| `--console-middlewares` | плагины Console; `cron` всегда, можно добавить | `--console-middlewares=openapi` |
| `--lang` | язык по умолчанию (BCP 47) | `--lang=zh-CN` |
| `--docker` | генерировать Docker-артефакты для прода | `--docker=true` \| `false` |
| `--tz` / `--timezone` | часовой пояс процесса | `--tz=Asia/Shanghai` |
| `--cluster` | схема кластера (не наслаивайте) | `--cluster=none` \| `cluster-listen` \| `pm2` |

Пример одноразовой генерации для CI / без вопросов (если переданы все параметры — вопросов не будет):

```bash
pnpm create aomex -- \
  --project=HelloAomex \
  --node=26.13.0 \
  --pm=pnpm \
  --orm=prisma \
  --db=mysql \
  --auth=bearer \
  --web-plugins=access-log,async-trace \
  --docs=swagger \
  --logger=console,file \
  --console-middlewares=openapi \
  --lang=zh-CN \
  --docker=true \
  --tz=Asia/Shanghai \
  --cluster=none
```

## Структура каталогов

Скаффолд примерно такой (в разных версиях чуть плывёт). Держитесь трёх линий: `src/web.ts` поднимает HTTP, `src/cli.ts` — терминал / Cron / запись OpenAPI на диск, `src/routers/` и `src/commanders/` — интерфейсы и команды; переиспользуемый middleware (аутентификация, формат ошибок, access log) — в `src/middleware/`, БД и кеш — в `src/services/`, **общие для обеих сторон**. Если выбран WebSocket, появятся ещё `src/ws.ts` и `src/channels/`.

| Файл / каталог | Зачем вы его правите |
| --- | --- |
| `src/web.ts` | поднять HTTP |
| `src/cli.ts` | терминальные команды / Cron / запись OpenAPI |
| `src/ws.ts` | поднять WebSocket (только если выбран шаблон websocket) |
| `src/routers/` | писать API; имя файла `xxx.router.ts` |
| `src/channels/` | события WebSocket; имя файла `xxx.channel.ts` (когда есть ws) |
| `src/commanders/` | писать CLI-команды; имя файла `xxx.cmd.ts` |
| `src/middleware/` | аутентификация, formatError, access log, Swagger и т.п.; имя файла `xxx.md.ts`; потом на `web.ts` / mount маршрутов |
| `src/services/` | БД, кеш, почта — SQL не кладите в `action` маршрута; кеш лежит в `cache.service.ts` |
| `src/schemas/` | переиспользуемая валидация, имя `xxx.schema.ts` (OpenAPI и CLI делят одну копию) |
| `src/configs/` | читать переменные окружения и переключать конфиг по среде |
| `src/models/` | модели Drizzle / Mongoose; имя `xxx.model.ts` (если выбран этот ORM) |
| `src/generated/` | сгенерированный клиент Prisma (если выбран Prisma); руками не правьте |
| `drizzle.config.ts` | конфиг миграций Drizzle (если выбран Drizzle); читает `src/models/*.model.ts` |
| `prisma/schema.prisma` | модели и связи Prisma (если выбран Prisma) |
| `aomex.md` | соглашения проекта для ИИ; корневой `AGENTS.md` на него ссылается |

Ненужное (prisma, i18n…) можно удалить — не держите «для вида». CORS, аутентификация, OpenAPI — отдельные пакеты, ставьте по мере надобности.

## Попробуйте изменить интерфейс

В скаффолде уже есть `src/routers/`. Новый файл — `*.router.ts` с `export const router = new Router()`. `routers('./src/routers')` читает этот каталог и вешает каждый экспортированный `Router`. Сначала валидация, потом action:

```typescript
// src/routers/hello.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', {
  mount: [
    query({ name: rule.string().default('world') }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.send({ message: `hello, ${ctx.query.name}` });
  },
});
```

После `pnpm start` откройте `/hello?name=ada` — к этому моменту `ctx.query.name` уже string.

## Попробуйте запустить команду

Console и Web **делят** services / schemas. Правите команды в `src/commanders/` или сразу гоняйте те, что дал скаффолд:

```bash
pnpm aomex hello
pnpm aomex hello --user Ada
```

Планировщик и запись OpenAPI тоже через `src/cli.ts` — см. [Cron](/ru/console/cron) · [Генерация OpenAPI](/ru/openapi/).

## Дальше

1. [Вход Web-приложения](/ru/web/) — обязательные поля `WebApp`, language, shutdown  
2. [Маршрутизация API](/ru/web/router) — mount, docs, disabled  
3. [Валидаторы](/ru/validators/) — как проверять поля и сужать типы  
4. [Сервисный слой](/ru/core/service) — куда класть БД и кеш  
5. [Вход Console-приложения](/ru/console/) — команды и Cron

При переходе с Express, Koa, NestJS, Fastify, Hono, Egg и т.п. — сверка写法 в [руководстве по миграции](/ru/migrate/). Изменения версий фреймворка — [релизы](/ru/starting/releases).
