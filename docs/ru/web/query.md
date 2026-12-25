---
outline: deep
---

# Строка запроса

Кусок адреса после `?`, например `page` и `keyword` в `/users?page=1&keyword=ada`, — это строка запроса. Фильтры списка, пагинация и сортировка обычно живут здесь.

В mount маршрута повесьте `query()` и через [валидаторы](/ru/validators/) опишите тип и диапазон каждого параметра. После успешной проверки в бизнесе читайте `ctx.query`; если не прошло — автоматически **422**, в action запрос не войдёт.

`query()` на этой странице — **middleware строки запроса**, не HTTP-глагол. Когда сложные условия кладут в тело, а запрос должен остаться только чтением и повторяемым, используйте [`router.query` на маршруте](/ru/web/router#http-methods) (HTTP QUERY). Если сервер ещё не поднят, сначала смотрите [вход Web-приложения](/ru/web/) и [маршруты API](/ru/web/router). `query()` импортируется из `@aomex/web`, `rule` — из `@aomex/common`, отдельный пакет не нужен. Полное описание `min`, `default`, `optional` — на странице [цепочечные методы валидаторов](/ru/validators/chain).

## Повесить пагинацию на /users

Вставьте весь блок ниже в `src/routers/user.router.ts`. Если файла нет — создайте:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(5).max(50).default(10),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, size, keyword } = ctx.query;
    ctx.send({ page, size, keyword, items: [] });
  },
});
```

`page` и `size` должны быть целыми; `page` не меньше 1. Если клиент не передал, подставляются `1` и `10`. `keyword` можно не передавать: тогда это `undefined`. После установки query() в action используйте `ctx.query`, не берите `ctx.request.query` как уже проверенные данные.

Запустите сервер (проект из генератора — `pnpm start`), затем:

```bash
curl 'http://localhost:3000/users?page=2&size=20&keyword=ada'
curl 'http://localhost:3000/users'
curl 'http://localhost:3000/users?page=0'
```

В первом ответе должны быть `"page": 2`, `"size": 20` (числа, не строки). Второй без параметров: `page` равен `1`, `size` равен `10`. Третий: `page=0` не проходит `min(1)`, HTTP-статус **422**, в action запрос не войдёт.

После установки query() в `ctx.query` только объявленные ключи. После `default()` отсутствующие параметры в типах — обязательные number или string. У поля с `optional()` тип содержит `undefined`. Без query() есть только более широкий `ctx.request.query` — не считайте его надёжным вводом.

::: warning
Не пишите в action руками `Number(ctx.request.query.page)`. Тогда нет 422, типы не сужаются, и в OpenAPI этих параметров тоже не будет.
:::

Строка запроса почти всегда приходит текстом. `rule.int()` по умолчанию превращает `'2'` в число `2`. Если для query включить `strict()`, `'2'` часто не пройдёт проверку. Обычно **не** включайте strict для строки запроса, см. [общие цепочки](/ru/validators/chain).

## Одна пагинация на несколько списков

Если нескольким спискам нужны `page` / `size` / `q`, вынесите поля в `src/schemas/*.schema.ts`, а на маршруте пишите `query(listQuerySchema)`. Потолок пагинации или значение по умолчанию меняете в одном месте, OpenAPI тоже идёт по тому же описанию. Что такое schema — на странице [schema](/ru/validators/schema).

Создайте `src/schemas/list-query.schema.ts`:

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  size: rule.int().max(100).default(20),
  q: rule.string().trim().optional(),
});
```

Потом сошлитесь на маршруте:

```typescript
// src/routers/user.router.ts
import { query, Router } from '@aomex/web';
import { listQuerySchema } from '@/schemas/list-query.schema';

export const router = new Router();

router.get('/users', { // [!code focus:7]
  mount: [query(listQuerySchema)],
  action: async (ctx) => {
    const { page, size, q } = ctx.query;
    ctx.send({ page, size, q, items: [] });
  },
});
```

После запуска:

```bash
curl 'http://localhost:3000/users?page=3&q=ada'
curl 'http://localhost:3000/users?page=0'
```

В первом ответе `page` должен быть `3`, `q` — `ada` без пробелов по краям. Второй: `page=0` не проходит `min(1)` из schema, должно быть **422**.

Если поле сортировки допускает только несколько фиксированных значений, используйте enum и задайте значение по умолчанию:

```typescript
query({
  sort: rule.enum(['name', 'createdAt'] as const).default('createdAt'),
}),
```

Запрос `/users?sort=email` даст 422; если `sort` не передать, `ctx.query.sort` будет `'createdAt'`.

Чтобы в OpenAPI добавить пояснение к параметру, пишите его на rule:

```typescript
query({
  page: rule.int().min(1).default(1).docs({ description: 'Номер страницы, с 1' }),
}),
```

## Как делить параметры пути, строку запроса и тело

Три источника входа не смешивайте: **query** — фильтры и пагинация (подходит для только читающего GET), **params** указывает на один ресурс в пути, **body** несёт содержимое при создании или обновлении. Если положить не туда, кэш, логи и OpenAPI разъедутся с реальным смыслом.

| Источник | Типичное применение | Страница |
| --- | --- | --- |
| query | Фильтр, пагинация, сортировка | эта страница |
| params | ID ресурса в пути, например `/users/:id` | [Параметры пути](/ru/web/params) |
| body | JSON или форма, которые шлют POST / PUT / PATCH | [Тело запроса](/ru/web/body) |

Если длинные JSON-условия фильтра запихнуть в query, адрес станет очень длинным, и кэш будет неудобен. Такое можно перевести на POST + `body()`, но наружу уже не обещайте «можно кэшировать как GET». Создавать ресурс и тащить большой JSON через query тоже не совпадает с обычной договорённостью.

Фронт страницы списка часто тащит ещё трекинговые параметры. Не требуйте без нужды кучу обязательных полей в query, иначе интегратору легко получить 422. `default()` даёт значение по умолчанию в типах, но исходный адрес в журнале доступа не обязан содержать `?page=1`.

Язык текста при ошибке проверки идёт за [WebApp.language](/ru/web/#language). Если ошибки нужно свести к единому JSON, см. [формат ошибок](/ru/web/errors). Как проверять id в пути — на странице [параметры пути](/ru/web/params).
