---
outline: deep
---

# Тексты Markdown

Многие поля **description** в OpenAPI рендерятся как [CommonMark](https://spec.commonmark.org/). Swagger UI, Redoc и Scalar разбирают эти пояснения. aomex не придумывает другой синтаксис: ты пишешь Markdown в строке; после генерации он попадает в контракт, и страница документации его показывает.

Удобно писать: фон API, пояснения по аутентификации, правила пагинации, описания ошибок. `summary` оставляй **коротким заголовком в одну строку** — сайдбар и список смотрят в основном на него.

Общесайтовые пояснения пиши в `docs.info.description`, групповые — в `docs.tags[].description`, одно API — в `docs.description` на уровне метода. После смены текстов сгенерируй снова; открыв UI документации, ты должен увидеть заголовки и списки уже отрисованными. Шаги генерации: [генерация OpenAPI](/ru/openapi/). При генерации передавай тот же `app`, что и в проде; `mount` руками не пиши. Откуда берутся имена групп: [теги](/ru/openapi/tags). Удобно, если одна из UI уже открыта и видно рендер; какую выбрать: [как выбрать UI документации](/ru/openapi/choose-ui).

Если в тексте есть угловые скобки вроде `` `Bearer <token>` ``, в **Markdown самого сайта документации** оберни их в обратные кавычки. Внутри строки OpenAPI description пиши как обычный текст.

## Напиши общесайтовые пояснения в generateOpenapi

Общесайтовые пояснения — в `docs.info.description`. Групповые — в `docs.tags[].description`; имена должны совпадать с тегами на маршрутах.

Создай или измени скрипт генерации (тот же `docs` можно передать в Console `openapi()`):

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: {
    openapi: '3.2.1',
    info: { // [!code focus:18]
      title: 'My API',
      version: '1.0.0',
      description: `
HTTP API для внутренних сервисов.

## Аутентификация

Кроме маршрутов, помеченных как публичные, передавай \`Authorization: Bearer <token>\`.

## Соглашения

| Пункт | Пояснение |
| --- | --- |
| Пагинация | \`page\` начинается с **1** |
| Время | ISO-8601, UTC |
`,
    },
    tags: [
      {
        name: 'User',
        description:
          'Домен пользователей.\n\nСм. [модель пользователя](https://wiki.example.com/user).',
      },
    ],
  },
});
```

Переводы строк в шаблонной строке попадают в контракт. Таблицы, заголовки, жирный и inline-код в Redoc обычно читаются легче, чем в Swagger. Ссылки — обычные Markdown-ссылки.

Запись Console тоже принимает `docs`; поля те же, только результат пишется в файл. См. раздел Console-записи на странице [генерация OpenAPI](/ru/openapi/).

После генерации открой UI документации: вверху страницы должны появиться пояснения «Аутентификация» и «Соглашения». Если изменил только скрипт, не сгенерировал снова, а UI всё ещё читает старый `openapi.json`, страница не изменится.

## Напиши длинное описание на одном маршруте

Длинное описание одного API пиши в `docs.description` на уровне метода. `summary` — короткая строка для списка. На уровне Router можно задать `deprecated` и т.п.; с уровнем метода это поверхностное слияние.

Когда весь файл уходит в офлайн, отметь это один раз на `new Router`; API из этого файла в UI документации будут зачёркнуты:

```typescript
// src/routers/legacy.router.ts
import { Router } from '@aomex/web';

export const router = new Router({
  prefix: '/legacy',
  docs: {
    tags: ['Legacy'],
    deprecated: true, // [!code highlight]
  },
});

router.get('/ping', {
  docs: { summary: 'Старый heartbeat (используй /v2/ping)' },
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

Напиши описание для карточки пользователя и объяви успешный / неуспешный выходы:

```typescript
// src/routers/user.router.ts
import { params, response, Router } from '@aomex/web';
import { rule } from '@aomex/common';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/:id', { // [!code focus:27]
  docs: {
    summary: 'Карточка пользователя',
    description: `
Взять пользователя по первичному ключу.

- Есть → **200** + объект пользователя
- Нет → **404** (см. глобальный формат ошибок)

\`\`\`
GET /users/42
\`\`\`
`,
  },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: 'Пользователь найден; body — поля профиля',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: 'Пользователь не найден' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

Сгенерируй снова и обнови UI документации, открой «Карточка пользователя» — должны быть видны список и пример запроса выше. Переводы строк в `summary` сжимают заголовок сайдбара в комок.

## Короткие пояснения к параметрам и ответам

`response({ description })` и `.docs({ description })` на валидаторах тоже принимают короткий Markdown. В пояснениях параметров лучше без сложных таблиц: места в сайдбаре мало.

```typescript
import { query } from '@aomex/web';
import { rule } from '@aomex/common';

query({
  page: rule.int().min(1).default(1).docs({
    description: 'Номер страницы, начиная с **1**', // [!code highlight]
  }),
});
```

Повесь это на маршрут списка; после генерации в колонке параметров UI должно быть «начиная с **1**».

## Куда что писать

| Случай | Куда |
| --- | --- |
| заголовок в сайдбаре | `docs.summary`, без переводов строк |
| пояснения и пример запроса одного API | `docs.description` на уровне метода |
| общесайтовые соглашения | `docs.info.description` у `generateOpenapi` / `openapi()` |
| введение к группе | `docs.tags[].description` |
| ограждение кода | в шаблонной строке пиши \`\`\`; если мешает внешнему TypeScript-fence, используй блок с отступом |

После смены текстов снова вызови `generateOpenapi` или `pnpm aomex openapi`, затем обнови UI документации. В режиме статического `openapi.json` файл нужно записать заново, иначе страница не обновится.

Чтобы посмотреть рендер Markdown, открой [Swagger UI](/ru/openapi/swagger-ui) · [Redoc UI](/ru/openapi/redoc-ui) · [Scalar UI](/ru/openapi/scalar-ui).
