---
outline: deep
---

# Тексты на Markdown

Многие поля **description** в OpenAPI рендерятся как **CommonMark** (Swagger UI и Redoc). Отдельного синтаксиса aomex нет: пишете Markdown в строках, после генерации его показывает сайт документации.

Подходит для: контекста API, auth, пагинации, таблиц кодов. `summary` держите **одной короткой строкой** — в списках и сайдбаре виден в первую очередь он.

## В `generateOpenapi`

Описание всего API — `docs.info.description`; описание группы — `docs.tags[].description` (имя tag как на маршрутах, см. [группировка Tags](/ru/openapi/tags)).

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: { // [!code focus:18]
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: `
面向内部服务的 HTTP API。

## 鉴权

除标注为公开的接口外，请带 \`Authorization: Bearer <token>\`。

## 约定

| 项 | 说明 |
| --- | --- |
| 分页 | \`page\` 从 **1** 起 |
| 时间 | ISO-8601，UTC |
`, // [!code highlight]
    },
    tags: [
      {
        name: 'User',
        description: '用户域。\n\n详见 [用户模型](https://wiki.example.com/user)。',
      },
    ],
  },
});
```

Переносы из template string попадают в Document; таблицы и заголовки в Redoc часто читаются лучше, чем в Swagger. Ссылки — обычный Markdown.

::: tip
Запись через Console (`openapi()` / `pnpm aomex openapi`) принимает те же `docs`, результат только пишется в файл.
:::

## На маршруте

Длинный текст operation — в `docs.description` на методе; `summary` — короткая строка для списка. На Router можно `deprecated` и т.д., мелкое слияние с методом. Снять весь файл с эксплуатации — один раз `deprecated` на `new Router`, и все operation в UI с зачёркиванием:

```typescript
export const router = new Router({
  prefix: '/legacy',
  docs: {
    tags: ['Legacy'],
    deprecated: true,
  },
});

router.get('/ping', {
  docs: { summary: '旧版心跳（请改用 /v2/ping）' },
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

```typescript
import { response, Router } from '@aomex/web';
import { rule } from '@aomex/common';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/:id', { // [!code focus:22]
  docs: {
    summary: '用户详情',
    description: `
按主键取用户。

- 存在 → **200** + 用户对象
- 不存在 → **404**（见全局错误格式）

\`\`\`
GET /users/42
\`\`\`
`, // [!code highlight]
  },
  mount: [
    response({
      statusCode: 200,
      description: '找到用户；body 为资料字段',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: '用户不存在' }),
  ],
  action: async (ctx) => {
    // …
  },
});
```

В `response({ description })` и `rule.*.docs({ description })` тоже можно короткий Markdown (в параметрах без тяжёлых таблиц).

```typescript
query({
  page: rule.int().min(1).default(1).docs({
    description: '页码，从 **1** 起', // [!code highlight]
  }),
}),
```

## На что смотреть при написании

| Сценарий | Совет |
| --- | --- |
| Заголовок в сайдбаре | `summary`, без переносов |
| Описание operation / пример | `docs.description` |
| Общие правила API | `generateOpenapi` → `docs.info.description` |
| Ввод по группе | `docs.tags[].description` |
| Блоки кода | \`\`\` внутри template string; следите, чтобы не ломать внешний TypeScript fence |

После правок снова `generateOpenapi` или обновите динамический Swagger / Redoc. В статическом `openapi.json` снова [генерация OpenAPI](/ru/openapi/).

## Дальше

- [Группировка Tags](/ru/openapi/tags): откуда имена и как переопределить
- [Генерация OpenAPI](/ru/openapi/): обход маршрутов и `app`
- [Swagger UI](/ru/openapi/swagger-ui) · [Redoc UI](/ru/openapi/redoc-ui): как выглядит Markdown