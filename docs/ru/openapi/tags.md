---
outline: deep
---

# Группировка Tags

В OpenAPI **tag** — группа в боковой колонке (Swagger / Redoc). aomex при обходе маршрутов вешает tags на каждую operation; если не указали — по умолчанию **имя файла маршрута** (без расширения).

## Общие tags на Router

Один раз на `new Router` для всего файла одной доменной зоны — **мелко сливается** в `docs` каждого маршрута:

```typescript
import { Router } from '@aomex/web';

export const router = new Router({ // [!code focus:4]
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/', {
  docs: { summary: '用户列表' },
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  docs: { summary: '用户详情' },
  action: async (ctx) => {
    ctx.send({ id: 1 });
  },
});
```

Обе operation попадут в группу **User**. Для `user.router.ts` без явных tags дефолт — `user.router`; для читаемости лучше задать домен явно.

## Переопределение или несколько доменов на маршруте

`docs` на методе и на Router **сливаются мелко** (позднее перекрывает раннее). Меняете только `summary` — `tags` с Router остаются; если на методе указали `tags`, они **полностью заменяют** Router, массивы не склеиваются.

```typescript
export const router = new Router({
  prefix: '/orders',
  docs: { tags: ['Order'] },
});

router.get('/export', {
  docs: { // [!code focus:4]
    tags: ['Order', 'Export'], // [!code highlight]
    summary: '导出订单',
  },
  action: async (ctx) => {
    ctx.send('ok');
  },
});
```

Интерфейс в нескольких доменах — несколько имён в одном массиве `tags`.

## Описание самого tag

`tags: ['User']` на маршруте даёт только **имя**. Вступление к группе (Markdown) — в `docs.tags` у `generateOpenapi` с тем же `name`:

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: { // [!code focus:12]
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
    tags: [
      {
        name: 'User',
        description: '用户与资料。\n\n- 列表分页从 **1** 起\n- 详情 404 表示不存在', // [!code highlight]
      },
      { name: 'Order', description: '下单与履约' },
    ],
  },
});
```

После генерации фреймворк **добавит** в `document.tags` имена с маршрутов, которых не было в `docs.tags` (только `name`, без description). Чтобы контролировать текст и порядок — заранее опишите частые группы в `docs.tags`.

Длинный Markdown (заголовки, списки, ссылки) — [тексты на Markdown](/ru/openapi/markdown).

## И `showInOpenapi`

`docs: { showInOpenapi: false }` — маршрут не попадает в контракт (например свой `/openapi.json`). Его tags не войдут в used-список и пустую группу не создадут.

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: {
    showInOpenapi: false,
    summary: 'OpenAPI 规范（仅供内部）',
    tags: ['Meta'],
  },
  action: async (ctx) => {
    const document = await generateOpenapi({
      routers: './src/routers',
      app,
      docs: {
        openapi: '3.2.1',
        info: { title: 'My API', version: '1.0.0' },
      },
    });
    ctx.send(document);
  },
});
```

Даже с `tags: ['Meta']` на Router эта operation не появится в контракте и отдельной группы **Meta** не будет.

## Дальше

- [Тексты на Markdown](/ru/openapi/markdown): длинные `info` / `description`
- [Генерация OpenAPI](/ru/openapi/): `generateOpenapi` и `app`
- [Swagger UI](/ru/openapi/swagger-ui) · [Redoc UI](/ru/openapi/redoc-ui): как выглядят группы