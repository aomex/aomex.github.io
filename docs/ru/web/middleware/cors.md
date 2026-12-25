---
outline: deep
---

# CORS

Фронтовая страница крутится на `http://localhost:5173`, API — на `http://localhost:3000`. `curl` достаёт JSON, а скрипт страницы в браузере прочитать его не может: в консоли часто `blocked by CORS policy`. Причина — политика одного источника в браузере: скрипт по умолчанию читает ответ только **со своего источника** (протокол, хост и порт совпадают).

[CORS](https://developer.mozilla.org/ru/docs/Web/HTTP/Guides/CORS) (Cross-Origin Resource Sharing, межсайтовый обмен ресурсами) — это набор заголовков ответа `Access-Control-*`, которыми сервер говорит браузеру: этому источнику можно читать этот ответ. Для POST, своих заголовков и других «непростых» запросов браузер сначала шлёт **preflight** (OPTIONS) и спрашивает, можно ли этот метод и эти заголовки.

`cors()` из `@aomex/cors` пишет эти заголовки и обрабатывает preflight. Сначала поднимите [Web-приложение](/ru/web/). Без [маршрутов API](/ru/web/router) CORS-заголовки всё равно можно записать; вы увидите только 404.

В корне проекта выполните:

```bash
pnpm add @aomex/cors
```

## Повесьте перед маршрутами, потом смотрите заголовки в curl

`mount` — это упорядоченный список middleware и маршрутов на приложении. `cors()` ставьте **перед** `routers(...)`: успешный ответ, 404 и 422 валидации получат CORS-заголовки. Если повесить после маршрутов, бизнес уже закончился с ошибкой; у preflight и тела ошибки могут не быть заголовков, фронт увидит только «CORS не прошёл» и спрячет настоящий 422.

Откройте `src/web.ts`, оставьте прежние `logger` / `language` / `proxyIP` и поменяйте только import и `mount`:

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Когда локально фронт и бэкенд на разных портах и **запрос не несёт Cookie**, `cors()` без аргументов отражает `Origin` из запроса в `Access-Control-Allow-Origin`, этого обычно хватает. Бизнес по-прежнему вызывает `ctx.send`.

Скаффолд запускается через `pnpm start`. Если такого скрипта нет, в корне проекта:

```bash
node --import tsx/esm --watch src/web.ts
```

Откройте ещё один терминал и притворитесь, что браузер прислал Origin:

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

При успехе в заголовках ответа похоже на:

```http
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
```

Откройте фронтовую страницу в браузере и вызовите этот API; в Network у этого запроса тоже должен быть `Access-Control-Allow-Origin`.

Дальше сымитируйте preflight:

```bash
curl -i -X OPTIONS \
  -H 'Origin: http://localhost:5173' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

При успехе статус **204**, плюс `Access-Control-Allow-Origin` и `Access-Control-Allow-Methods`. OPTIONS без `Access-Control-Request-Method` **не** считается preflight; запрос идёт дальше и часто заканчивается 404.

Когда браузер пишет про CORS, сначала проверьте, что `cors()` стоит перед `routers('./src/routers')`. Общие правила порядка монтирования — в [Middleware](/ru/core/middleware).

Если в запросе нет `Origin` (открыли адрес из терминала, вызов сервер–сервер), middleware **не** пишет `Access-Control-Allow-Origin`. `Origin: null` (песочница iframe и похожее) CORS никогда не получает. `cors()` без аргументов значит, что любая страница может читать ваши ответы; для локальной отладки это нормально, **в проде поставьте белый список**.

## Вход по Cookie должен явно назвать разрешённые источники

`credentials` — можно ли в этом кросс-доменном запросе слать учётные данные (Cookie, заголовок `Authorization`, клиентский сертификат). По умолчанию `false`. Фронтовый `fetch` должен быть с `credentials: 'include'` (или XHR `withCredentials`); Cookie уйдёт, только когда включены обе стороны.

Когда фронт и API **разных источников** и вы используете вход по Cookie вроде [Session](/ru/web/auth/auth-session-strategy), поставьте `true`. Если token живёт только в заголовке `Authorization` и Cookie не нужны, обычно хватает значения по умолчанию.

После `credentials: true` обязательно задайте `origin` или включите `allowLocalhost`, иначе приложение не стартует. Без аргументов больше нельзя отражать Origin, и нельзя писать `origin: '*'`. Спецификация и браузеры не принимают «любой источник + учётные данные».

Замените `cors()` в `src/web.ts` на:

```typescript
// в mount в src/web.ts
cors(), // [!code --]
cors({ // [!code ++]
  origin: 'https://app.example.com', // [!code ++]
  credentials: true, // [!code ++]
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code ++]
  exposeHeaders: ['X-Request-Id'], // [!code ++]
}), // [!code ++]
```

```bash
curl -i -H 'Origin: https://app.example.com' http://localhost:3000/users
```

При успехе кроме `Access-Control-Allow-Origin: https://app.example.com` будет ещё `Access-Control-Allow-Credentials: true`. Origin вне списка (например `https://evil.example`) не получит ни того, ни другого, скрипт страницы не прочитает body.

`credentials` можно задать и функцией. Если она вернула `true`, разрешённые источники всё равно должны быть уже настроены; без настройки ошибка бросается на **этапе запроса**:

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: (ctx) => { // [!code highlight]
    return ctx.request.pathname.startsWith('/api/');
  },
}),
```

Session ещё нужен [CSRF](/ru/web/security/csrf), а фронтовый `fetch` — `credentials: 'include'`. Если включили CORS credentials и не повесили CSRF, другой сайт всё ещё может одолжить Cookie входа в браузере и слать изменяющие запросы. `allowHeaders` и `exposeHeaders` разобраны ниже в «Какие методы и заголовки разрешает preflight».

## Какие фронты могут читать: `origin`

`origin` решает, что писать в `Access-Control-Allow-Origin`, то есть **какие источники страниц могут читать ваш API**.

| Как писать | Что будет, если не задать или написать так | Когда использовать |
| --- | --- | --- |
| Нет `origin` и `allowLocalhost` выключен | Без учётных данных отражается `Origin` из запроса | Локальная отладка, публичные API без Cookie |
| Строка, один точный источник | Проходит только этот источник | В проде один фронтовый домен |
| Массив строк | Проходят только источники из списка | У приложения и админки свои домены |
| Шаблон с `*` | Сопоставление по правилам ниже | Несколько сред делят родительский домен |
| Функция | Разрешённый источник считается по запросу | Список в базе или разделение по пути |
| `'*'` | Всегда `Access-Control-Allow-Origin: *` | Полностью публичные API только на чтение, **без** учётных данных |
| `''` | Явно выключить CORS | Среда должна закрыть кросс-домен |

Без `*` каждая запись должна совпасть с Origin браузера **целиком**: протокол, хост и порт, без пути и без `/` в конце. `HTTPS://App.Example.com` или `https://app.example.com:443` не совпадёт с `https://app.example.com`, запрос не пройдёт.

```typescript
cors({
  origin: 'https://app.example.com',
}),
```

При совпадении отражается **Origin из запроса**. При промахе CORS-заголовки не пишутся, запрос всё равно доходит до маршрута. В браузере это выглядит как отказ CORS.

Когда приложение и админка на разных доменах:

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

Хвост вроде `https://app.example.com.evil.com` не должен совпасть. Пустой массив `origin: []` значит, что ни один бизнес-источник не пройдёт; если ещё включён `allowLocalhost`, пройдут только локальные источники.

Когда список надо считать по запросу, берите функцию. Верните конкретный источник, чтобы разрешить; `undefined` — для этого запроса CORS не включать; `''` — явно выключить. Функция может быть `async`.

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
}),
```

С включёнными учётными данными не возвращайте «кто бы ни прислал, тот Origin и отдадим». Возвращаемое значение должно быть каноническим Origin; запись вроде `HTTPS://app.example.com` CORS не даст.

## Поддомены с `*`, литерал `*` и выключение CORS

Когда несколько фронтов делят родительский домен, в строке или массиве можно писать `*`. `*` должен **занимать весь сегмент** (границы — `.`, `/`, `:` или края строки) и совпадает только с сегментом **без точек**.

- `*.example.com` пропускает `https://app.example.com` и `http://bar.example.com:8080`.
- **Не** пропускает вершину `https://example.com` и **не** пропускает `https://a.b.example.com`. Для двух уровней пишите `*.*.example.com`.
- Шаблон **без** `://` сравнивает только хост. Шаблон **с** `://` ещё требует протокол и порт.
- Склеенные формы вроде `*example.com` или `ex*mple.com` никогда не совпадают.
- `origin: ['*']` **не** значит «разрешить всё» и никогда не совпадает. Чтобы написать литерал `*`, нужна строка `origin: '*'`, и учётные данные должны быть выключены.

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  credentials: true,
}),
```

Одной wildcard-строки тоже достаточно:

```typescript
cors({
  origin: '*.example.com',
  credentials: true,
}),
```

Если фронт — `https://example.com`, а вы написали только `*.example.com`, preflight не пройдёт. Пришлите настоящий Origin через `curl` и посмотрите, появились ли разрешающие заголовки.

Полностью публичный API только на чтение без Cookie может взять `origin: '*'`; тогда запросу Origin не нужен. Написать `*` при включённых `credentials` бросит ошибку при создании middleware. Чтобы в какой-то среде совсем выключить кросс-домен, напишите `origin: ''`; даже с `allowLocalhost` локальные источники не пройдут.

```typescript
cors({
  origin: '*',
}),
```

```typescript
cors({
  origin: '',
}),
```

## Локальная разработка: `allowLocalhost`

Боевые домены лежат в `origin`, а локальный фронт — `http://localhost:5173`. После включения `allowLocalhost` хосты `localhost`, `*.localhost`, `127.0.0.1` и `::1` с протоколом `http:` или `https:` пропускаются на любом порту. По умолчанию `false`.

Включите только это и не пишите `origin`: пройдут только локальные источники, чужие сайты не отражаются. Это не замена прод-`origin`. В проде обязательно выключайте:

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
}),
```

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

Должно быть `Access-Control-Allow-Origin: http://localhost:5173`. С `https://evil.com` этой строки не будет. При `origin: ''` или функции, которая вернула пустую строку, локальный переключатель тоже перестаёт действовать.

## Какие методы и заголовки разрешает preflight

### `allowMethods`

Preflight спрашивает, можно ли следующий метод. `allowMethods` пишется в `Access-Control-Allow-Methods`. По умолчанию `GET,HEAD,QUERY,PUT,POST,DELETE,PATCH`. Подойдёт массив или строка через запятую. `allowMethods: undefined` значит, что в ответе preflight этого заголовка **не будет**.

```typescript
cors({
  origin: ['https://app.example.com', 'https://admin.example.com'],
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

Это влияет только на preflight браузера. Если preflight разрешил DELETE, незащищённый API удаления от этого не становится безопасным. Обычно оставляйте значение по умолчанию; `undefined` пишите, только если явно не хотите объявлять список методов:

```typescript
cors({
  origin: 'https://app.example.com',
  allowMethods: undefined,
}),
```

### `allowHeaders`

Preflight ещё спрашивает, какие заголовки запроса придут. `allowHeaders` пишется в `Access-Control-Allow-Headers`. Если не задать, `Access-Control-Request-Headers` из preflight копируется как есть. Session + CSRF обычно нужны `Content-Type` и `x-csrf-token`; для Bearer ещё `Authorization`.

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: x-csrf-token' \
  http://localhost:3000/users
```

Если забыть `x-csrf-token`, preflight в браузере не проходит, настоящий POST не уходит, и кажется, что сломались CSRF или вход.

### `exposeHeaders`

По умолчанию браузер даёт скрипту страницы читать только короткий список безопасных заголовков ответа. Если API возвращает `X-Request-Id`, фронтовый `response.headers.get('X-Request-Id')` будет `null`, пока сервер не напишет `Access-Control-Expose-Headers`. По умолчанию не задано. См. [MDN: Access-Control-Expose-Headers](https://developer.mozilla.org/ru/docs/Web/HTTP/Reference/Headers/Access-Control-Expose-Headers).

```typescript
cors({
  origin: 'https://app.example.com',
  exposeHeaders: ['X-Request-Id', 'Content-Encoding'],
}),
```

GET с Origin должен показать этот заголовок. Если свой заголовок виден в Network, а код фронта его не читает, как раз не хватает этой опции.

### `maxAge`

После успешного preflight браузер может закэшировать разрешённые методы и заголовки. `maxAge` соответствует `Access-Control-Max-Age`, единица — **секунды**, можно писать и `'3600'`. По умолчанию `3600`. Появляется только в ответе preflight. Если только что поменяли конфиг локально, а браузер ещё ходит по старому, на время поставьте `-1`; в проде можно растянуть до суток, `86400`. После смены разрешённых заголовков или методов кэшированный браузер увидит новые правила только когда истечёт старый кэш.

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
}),
```

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
}),
```

На OPTIONS смотрите `Access-Control-Max-Age`. Если локально поменяли `allowHeaders`, а это не действует, сначала поставьте `maxAge` в `-1` или очистите кэш браузера.

## Кросс-доменная изоляция и доступ к частной сети

Для обычного JSON API и админки следующие две опции не включайте.

`secureContext` добавляет заголовки изоляции для страниц, которым нужен `SharedArrayBuffer`: `Cross-Origin-Opener-Policy: same-origin` и `Cross-Origin-Embedder-Policy: require-corp`. По умолчанию `false`. Если включить по ошибке, кросс-доменные картинки и скрипты без подходящих CORP-заголовков не загрузятся. См. [SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer).

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true, // [!code highlight]
}),
```

`privateNetworkAccess` закрывает Chrome [Private Network Access](https://wicg.github.io/private-network-access/): когда публичная страница ходит во внутренний API пользователя, preflight несёт `Access-Control-Request-Private-Network`. После включения в ответе будет `Access-Control-Allow-Private-Network: true`. По умолчанию `false`.

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  privateNetworkAccess: true, // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Private-Network: true' \
  http://localhost:3000/users
```

После включения у preflight должен быть этот разрешающий заголовок; обычный GET его не несёт. Запишите в `origin` **каждый** источник, который будет звать этот API из браузера, включая сайт документации и админку. Локальный Session пишет боевой домен в `origin` и включает `allowLocalhost`; в проде локальный переключатель выключайте. Безопасные заголовки ответа — в [Helmet](/ru/web/security/helmet).
