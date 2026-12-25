---
outline: deep
---

# Защита от CSRF

Когда браузер заходит на ваш сайт, он сам прикладывает Cookie этого сайта. Если пользователь уже вошёл, уйдёт и Cookie входа. Если страница атакующего заставит браузер сделать POST на ваш API, сервер может решить, что «это действует сам пользователь» — это межсайтовая подделка запроса (CSRF).

`@aomex/csrf` закрывает это двойной отправкой Cookie: сервер выдаёт Cookie, который JavaScript фронта **может прочитать** (имя по умолчанию `csrfToken`); фронт на изменяющих запросах кладёт то же значение в заголовок (имя по умолчанию `x-csrf-token`). Запрос идёт дальше, только если обе стороны совпали. Страница атакующего не читает Cookie вашего сайта, поэтому не соберёт правильный заголовок.

Почти всегда идёт в паре с [Session](/ru/web/auth/auth-session-strategy). Если вы пользуетесь только заголовками вроде `Authorization: Bearer <token>` и не опираетесь на вход по Cookie, CSRF обычно не вешают. Если HTTP-сервер ещё не запущен, сначала [точка входа Web-приложения](/ru/web/). Когда фронт в браузере и API — разные источники, сначала настройте [CORS](/ru/web/middleware/cors): с Cookie обязательно `credentials: true` и явный `origin`.

## Установка

В корне проекта выполните:

```bash
pnpm add @aomex/csrf
```

Когда кросс-доменные запросы ещё и шлют Cookie, поставьте оба пакета:

```bash
pnpm add @aomex/cors @aomex/csrf
```

## Повесьте перед routers

`csrf()` без аргументов уже работает:

- `GET` / `HEAD` / `OPTIONS` / `QUERY`: только выдаёт или продолжает Cookie, заголовок не проверяет
- `POST` / `PUT` / `PATCH` / `DELETE` и другие изменяющие методы: Cookie и заголовок должны совпасть, иначе **403**

Положите CSRF в `mount` в `src/web.ts` и поставьте перед `routers('./src/routers')`:

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:5]
    cors({ origin: 'https://app.example.com', credentials: true }),
    csrf(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

При выкладке на одном сайте (фронт и бэкенд одного источника) CORS можно не вешать; CSRF всё равно лучше повесить. Для локальной отладки на разных портах замените CORS `origin` на адрес фронта, например `http://localhost:5173`.

После запуска отправьте GET любым HTTP-клиентом (можно открыть адрес в браузере):

```bash
curl -i http://localhost:3000/
```

При успехе вы увидите:

- заголовок ответа `Set-Cookie: csrfToken=...` и **без** `HttpOnly` (чтобы скрипт фронта мог прочитать)
- по умолчанию `SameSite=Strict`, `Path=/`
- сам этот GET возвращает бизнес-статус (например 200); из-за отсутствия CSRF-заголовка 403 не будет

Потом отправьте POST без заголовка:

```bash
curl -i -X POST http://localhost:3000/
```

Должен быть **403**. Если у этого запроса не было валидного Cookie, в ответе всё равно может прийти только что выданный `Set-Cookie`, чтобы фронт прочитал его и повторил. Когда язык `ru-RU`, тело 403 обычно «Ошибка проверки CSRF».

Вешать обязательно перед `routers`. Когда проверка не прошла и сработала обработка ошибок, а CSRF стоит позже, только что выданный `Set-Cookie` может не дойти до браузера, и у фронта так и не будет token.

Middleware вешает на `ctx` поле `csrfToken` (текущая строка token). Следующие middleware и action маршрута того же запроса могут читать `ctx.csrfToken`. CSRF читает только Header и Cookie, не body, и не мешает `body()` на маршруте.

Когда кросс-домен ещё и несёт Cookie входа, CORS должен быть с `credentials: true`, явным `origin` и разрешённым `x-csrf-token` в `allowHeaders`. Как выглядит пропущенная настройка — на странице [CORS](/ru/web/middleware/cors).

## Как фронт это передаёт

Сначала любой GET (или откройте страницу), чтобы браузер сохранил Cookie `csrfToken`. Потом прочитайте значение через `document.cookie` (или свой помощник cookie). На изменяющих запросах добавьте заголовок `x-csrf-token` с тем же значением, что в Cookie; если ещё опираетесь на Cookie входа, поставьте `credentials: 'include'`.

Фрагмент ниже — код браузера; не вставляйте его в `src/web.ts`:

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  if (!row) {
    return undefined;
  }
  return row.slice('csrfToken='.length);
}

await fetch('/api/orders', {
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ sku: 'A1' }),
});
```

При успехе POST возвращает бизнес-результат (например 200). Если поменяли имя Cookie или заголовка, поменяйте и имена, которые читает фронт.

Сразу POST на API, когда в браузере **ещё нет Cookie**: будет 403, но в ответе часто уже есть новый Cookie. После того как фронт его прочитал, отправьте ещё раз. При 403 не печатайте token на странице пользователю.

## cookie

Настройка имени и атрибутов CSRF Cookie. Двойная отправка требует, чтобы скрипт фронта мог прочитать этот Cookie, поэтому `httpOnly` принудительно `false`, и этого поля нет в типах.

Если не передать, имя — `csrfToken`; остальные атрибуты идут по умолчанию `setCookie` фреймворка: `path: '/'`, `sameSite` Strict; на HTTPS-запросах ещё `Secure`. Без `maxAge` это сессионный Cookie; после закрытия вкладки браузер сам решает, выбросить ли его.

Сначала смените имя, чтобы совпасть с фронтом, который уже использует `XSRF-TOKEN`:

```typescript
csrf({
  cookie: { name: 'XSRF-TOKEN' },
  headerName: 'x-xsrf-token',
});
```

После смены имя в `Set-Cookie` у GET должно стать `XSRF-TOKEN`. Чтение на фронте и заголовок запроса тоже переведите на новые имена, иначе изменяющие запросы дадут 403.

В объекте cookie можно задать ещё такие поля (все необязательные):

| Поле | Что делает | Когда менять |
| --- | --- | --- |
| `name` | Имя Cookie | Когда контракт фронта не `csrfToken` |
| `sameSite` | Уходит ли этот Cookie при кросс-сайтовых запросах | Кросс-сайтовые фронты часто ставят `'lax'`; `'none'` ещё требует `secure: true` |
| `path` | На какие пути действует Cookie | Когда API живёт только под `/api`, можно написать `'/api'` |
| `domain` | На какой домен действует Cookie | Пишите, только когда поддомены делят Cookie, например `'.example.com'` |
| `maxAge` | Срок жизни в секундах | Когда нужно сохранить после закрытия браузера |
| `expires` | Дата истечения `Date` | Та же задача, что у `maxAge`; обычно пишут одно |
| `secure` | Слать только по HTTPS | Прод на HTTPS: оставьте значение по умолчанию или явно `true` |
| `partitioned` | Разделённый Cookie (CHIPS) | Рассматривайте только для кросс-сайтовых встраиваний и если браузер поддерживает |
| `priority` | `'low'` / `'medium'` / `'high'` | Менять нужно редко |

Выровняйте SameSite, путь и срок с бизнес-Cookie:

```typescript
csrf({
  cookie: {
    name: 'csrfToken',
    sameSite: 'lax', // [!code highlight]
    path: '/',
    maxAge: 86400,
    secure: true,
  },
});
```

`maxAge: 86400` — это 86400 секунд (сутки). После правки `curl -i` и проверьте, что в `Set-Cookie` есть `SameSite=Lax`, `Max-Age=86400` и по-прежнему нет `HttpOnly`.

Когда фронт на `https://app.example.com`, а API на `https://api.example.com`, значение по умолчанию `SameSite=Strict` может значить, что браузер кросс-сайтом вообще не пришлёт CSRF Cookie, и изменяющие запросы дадут 403. Если `path` равен `/api`, а страница фронта на `/`, скрипт может не прочитать Cookie. `sameSite: 'none'` без `secure` — браузер выбросит Cookie.

## headerName

Из какого заголовка запроса сервер читает token, который прислал фронт. По умолчанию `x-csrf-token`. Регистр не важен, `X-CSRF-Token` тоже работает.

Когда фронт или шлюз уже договорились про `x-xsrf-token`, поставьте то же имя. CORS `allowHeaders` тоже должен этот заголовок разрешить.

```typescript
csrf({
  headerName: 'x-xsrf-token',
});
```

Если сервер сменил имя заголовка, а фронт всё ещё шлёт `x-csrf-token`, все изменяющие запросы дадут 403. Если поменяли только CSRF и забыли CORS `allowHeaders`, preflight в браузере не проходит, и кажется, что сломался CORS.

## ignoreMethods

Список HTTP-методов, которые «только выдают / продолжают Cookie, заголовок не проверяют». По умолчанию `GET`, `HEAD`, `OPTIONS`, `QUERY`. Регистр не важен.

Большинство сайтов оставляют значение по умолчанию. Целиком подменять список стоит, только когда вы явно хотите «PUT тоже считать безопасным» или «даже GET должен слать заголовок». Если передали список, значения по умолчанию больше не подмешиваются.

Исключить PUT из проверки (Cookie всё равно выдаётся):

```typescript
csrf({
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT'],
});
```

Требовать совпадение Cookie и заголовка даже на GET (тесты или особый шлюз). Пустой массив значит, что проверяются все методы:

```typescript
csrf({
  ignoreMethods: [],
});
```

Тогда первый GET без заголовка тоже даст 403, но в ответе всё равно будет только что выданный Cookie.

Записать `POST` в `ignoreMethods`, чтобы пропустить webhook, значит выключить CSRF для всех изменяющих запросов сайта. Пропустить отдельные пути — через `ignore` ниже. Передать `ignoreMethods: ['GET']` и забыть `HEAD` / `OPTIONS` — preflight или HEAD могут внезапно дать 403.

## ignore

По этому запросу решить, пропускать ли проверку. Верните `true`, чтобы пропустить; Cookie всё равно выдаётся или продолжается. Функция может быть синхронной или возвращать Promise. Если не передать, никто не пропускается (безопасные методы по-прежнему обрабатывает `ignoreMethods`).

Колбэки сторонних платежей и пробы балансировщика не имеют Cookie браузера и не должны идти через двойную отправку. Пропускайте такие входы по пути; не выключайте CSRF глобально.

```typescript
csrf({
  ignore: (ctx) => { // [!code focus:6]
    if (ctx.request.pathname.startsWith('/webhooks/')) {
      return true;
    }
    return ctx.request.pathname === '/health';
  },
});
```

После пропуска POST на `/webhooks/pay` без CSRF-заголовка должен вернуть бизнес-результат, а не 403; тот же POST на `/api/orders` по-прежнему должен дать 403.

Если `ignore` слишком широкий (например любой POST возвращает `true`), защита ничего не делает. Сравнивайте по `pathname`, а не по полному URL, где может быть query string, иначе `/health?from=lb` может не совпасть, и проба получит 403.

## Прочитать текущий token в маршруте

После того как CSRF повешен, action маршрута может читать `ctx.csrfToken`. Фронт обычно сам читает Cookie; если страницы рендерятся на сервере, token можно положить в скрытое поле формы:

```typescript
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/csrf-token', {
  action: async (ctx) => {
    ctx.send({ csrfToken: ctx.csrfToken }); // [!code highlight]
  },
});
```

Сначала GET `/csrf-token`: значение в JSON должно совпасть с Cookie. Изменяющие запросы всё равно требуют, чтобы Cookie и заголовок совпали; этот API только на чтение двойную отправку не заменяет.

Полный путь входа по Cookie — в [стратегии Session](/ru/web/auth/auth-session-strategy). Безопасные заголовки — в [Helmet](/ru/web/security/helmet).
