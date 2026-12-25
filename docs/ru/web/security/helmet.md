---
outline: deep
---

# Безопасные заголовки Helmet

Другой сайт встраивает вашу страницу в iframe, браузер угадывает тип файла по содержимому, редирект отдаёт полный URL третьей стороне — **безопасные заголовки** в ответе говорят браузеру, как с этим поступать. Без них проще кликджекинг и MIME-сниффинг.

[helmet](https://helmet.js.org/) — middleware, который пишет эти заголовки. `@aomex/helmet` подключает его к Web middleware aomex; форма опций совпадает с апстримом [`HelmetOptions`](https://helmetjs.github.io/). Helmet **не занимается CORS**: кросс-домен по-прежнему настраивается отдельно в [CORS](/ru/web/middleware/cors).

Если HTTP-сервер ещё не запущен, сначала [точка входа Web-приложения](/ru/web/). `mount` — как повесить middleware на приложение; порядок — в [Middleware](/ru/core/middleware). Эта страница правит `src/web.ts`.

## Установка

В корне проекта выполните:

```bash
pnpm add @aomex/helmet
```

`@aomex/helmet` зависит от уже стоящих в проекте `@aomex/web` и `@aomex/common`. После установки в `package.json` в `dependencies` он должен появиться.

## Сначала повесьте набор по умолчанию

`helmet()` без аргументов пишет набор безопасных заголовков браузера по апстрим-умолчанию. Когда отдаёте HTML, админку или сайт документации, положите его в `mount` у `WebApp` и поставьте **перед** `routers('./src/routers')`, чтобы 404 и ошибки валидации тоже получили заголовки.

Откройте `src/web.ts`, добавьте import и поставьте `helmet()` первым в `mount` (оставьте прежние `logger` / `language` / `proxyIP`):

```typescript
// src/web.ts
import { helmet } from '@aomex/helmet';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    helmet(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Скаффолд запускается через `pnpm start`. Если такого скрипта нет, в корне проекта выполните `node --import tsx/esm --watch src/web.ts`.

Откройте DevTools браузера → Network, кликните любой запрос к этому сайту и посмотрите **Response Headers**. Набор по умолчанию примерно такой:

| Заголовок ответа | Как примерно выглядит по умолчанию | От чего защищает |
| --- | --- | --- |
| `X-Content-Type-Options` | `nosniff` | Браузер разбирает объявленный тип, MIME не угадывает |
| `X-Frame-Options` | `SAMEORIGIN` | Другие сайты не встраивают вашу страницу в iframe |
| `Referrer-Policy` | `no-referrer` | При переходе полный URL источника не уходит |
| `Cross-Origin-Opener-Policy` | `same-origin` | Изолирует контекст просмотра |
| `Cross-Origin-Resource-Policy` | `same-origin` | Ограничивает чтение ваших ресурсов другими источниками |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | Браузер дальше предпочитает HTTPS |
| `Content-Security-Policy` | Набор директив `*-src` по умолчанию | Ограничивает, какие скрипты, картинки и похожее страница может грузить |
| `Origin-Agent-Cluster` | `?1` | Изолирует agent cluster по источнику |
| `X-DNS-Prefetch-Control` | `off` | Выключает DNS prefetch |
| `X-Download-Options` | `noopen` | Старый IE не открывает загрузки в контексте сайта |
| `X-Permitted-Cross-Domain-Policies` | `none` | Ограничивает файлы кросс-доменной политики Adobe |
| `X-XSS-Protection` | `0` | Выключает устаревший XSS-фильтр |
| (снят) `X-Powered-By` | В ответе больше не появляется | Меньше отпечатка фреймворка |

По умолчанию **не** пишется `Cross-Origin-Embedder-Policy`. Включите позже, если нужно.

API только с JSON или шлюз, который уже добавляет заголовки, может обойтись без Helmet. С H5 или админкой лучше повесить.

Если повесить после `routers`, 404, который не совпал ни с одним маршрутом, может остаться без безопасных заголовков. С сайтом документации или HTML надёжнее ставить Helmet первым. `helmet()` возвращает обычный Web middleware и не вешает бизнес-поля на `ctx`. Вместе с CORS оба ставятся перед `routers`.

## Как передавать опции

Все аргументы `helmet()` необязательны: если не передать, всё берётся из апстрим-умолчаний. Каждую позицию можно поставить в `false` и выключить этот кусок; объектные опции ещё можно дать как `true` (включить с умолчаниями этой позиции) или объектом для тонкой настройки.

Сохраните, отправьте ещё один запрос и сверьте заголовок в Network.

### contentSecurityPolicy

Пишет `Content-Security-Policy` и ограничивает, какие скрипты, стили, картинки и API страница может грузить. Со фронтовой страницей это самая частая правка.

Умолчание без аргументов уже включает довольно строгий CSP. Когда фронт тянет скрипты с CDN или ходит в API другого домена, разрешите их по реальному списку ресурсов. Страницы документации вроде Swagger / Redoc часто используют инлайн-скрипты; если локальная документация не стартует, CSP пока можно выключить.

Самое простое — явно включить или выключить:

```typescript
helmet({
  contentSecurityPolicy: true,
});
```

Выключить CSP:

```typescript
helmet({
  contentSecurityPolicy: false,
});
```

Чтобы ужесточить по ресурсам, передайте объект. Имена директив можно писать camelCase (`defaultSrc`) или через дефис (`default-src`). Ключевые слова в кавычках должны идти с кавычками, например `"'self'"`:

```typescript
helmet({
  contentSecurityPolicy: { // [!code focus:8]
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      scriptSrc: ["'self'", 'https://cdn.example.com'],
      connectSrc: ["'self'", 'https://api.example.com'],
    },
  },
});
```

В объекте ещё есть:

| Поле | Что делает | По умолчанию |
| --- | --- | --- |
| `directives` | Директивы, которые пишутся в CSP | Сливаются с апстрим-умолчанием |
| `useDefaults` | Сначала брать апстрим-директивы, потом поверх накладывать ваши `directives` | `true` |
| `reportOnly` | При `true` слать `Content-Security-Policy-Report-Only`: только отчёт, без блокировки | `false` |

Сначала наблюдать, не блокируя — включите `reportOnly`:

```typescript
helmet({
  contentSecurityPolicy: {
    reportOnly: true, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
    },
  },
});
```

Когда апстрим-умолчания не нужны и вы сами пишете полный набор директив:

```typescript
helmet({
  contentSecurityPolicy: {
    useDefaults: false, // [!code highlight]
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
    },
  },
});
```

Значение директивы может быть и функцией, которая считается на каждом запросе:

```typescript
helmet({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: [
        "'self'",
        (req) => {
          return req.headers.host === 'localhost:3000'
            ? "'unsafe-inline'"
            : "'self'";
        },
      ],
    },
  },
});
```

Скопировать строгий шаблон CSP и забыть разрешить настоящие домены CDN / скриптов — страница белая, в консоли пачка ошибок CSP. Выключить CSP в проде «для удобства» расширяет поверхность инлайн-скриптов. `useDefaults: false` без `directives` (или без обязательного `defaultSrc`) бросит ошибку при создании или на первом запросе.

Меньше трения локально, потом ужесточить в проде — переключайте по окружению:

```typescript
const security =
  process.env.NODE_ENV === 'production'
    ? helmet()
    : helmet({ contentSecurityPolicy: false });

// mount: [security, routers('./src/routers')]
```

| Среда | Совет |
| --- | --- |
| Прод (админка / H5) | Включить; CSP сверить со списком ресурсов фронта |
| Прод (только JSON, без HTML) | По желанию; можно опустить, если шлюз уже добавляет заголовки |
| Локально | Документация / Swagger могут временно взять `contentSecurityPolicy: false` |

### crossOriginEmbedderPolicy

Пишет `Cross-Origin-Embedder-Policy` и требует, чтобы кросс-доменные ресурсы, которые встраивает страница, явно разрешали загрузку. **По умолчанию этот заголовок не пишется.**

Включайте и выбирайте политику, когда странице нужна кросс-доменная изоляция, или когда она встраивает сторонний iframe / кросс-доменную картинку, а другая сторона не прислала подходящие CORP / CORS. API только с JSON обычно не трогают.

Включить политику по умолчанию `require-corp`:

```typescript
helmet({
  crossOriginEmbedderPolicy: true,
});
```

Для тонкой настройки передайте объект. `policy` может быть `'require-corp'`, `'credentialless'` или `'unsafe-none'`:

```typescript
helmet({
  crossOriginEmbedderPolicy: {
    policy: 'credentialless', // [!code highlight]
  },
});
```

Если `require-corp` уже включён, а админка ещё встраивает сторонний виджет, в консоли будут ошибки кросс-доменного встраивания. Перейти на `unsafe-none`, когда изоляция не нужна, — сознательно ослабить страницу.

### crossOriginOpenerPolicy

Пишет `Cross-Origin-Opener-Policy` и изолирует ссылки между окнами вроде `window.opener`. По умолчанию включено, политика `same-origin`.

Вход через всплывающее OAuth-окно или страница, которая делает `postMessage` с кросс-доменным окном, при умолчании `same-origin` может оборваться:

```typescript
helmet({
  crossOriginOpenerPolicy: {
    policy: 'same-origin-allow-popups', // [!code highlight]
  },
});
```

`policy` ещё может быть `'same-origin'`, `'noopener-allow-popups'` или `'unsafe-none'`. Выключить весь кусок — `false`. Если главное окно после OAuth-попапа так и не получило результат, COOP часто слишком строгий. После правки подтвердите в Network, что заголовок — та политика, которую вы написали.

### crossOriginResourcePolicy

Пишет `Cross-Origin-Resource-Policy` и ограничивает, могут ли другие источники читать ваш ответ как картинку, скрипт или похожий ресурс. По умолчанию включено, политика `same-origin`.

Статику или шрифты, которые должен грузить другой поддомен или сайт партнёра, умолчание блокирует. Можно сменить на `'same-site'` или `'cross-origin'`:

```typescript
helmet({
  crossOriginResourcePolicy: {
    policy: 'cross-origin', // [!code highlight]
  },
});
```

Если фронт на `https://app.example.com` тянет картинку с `https://cdn.example.com`, а ответ CDN — `same-origin`, браузер откажет. После правки проверьте, что заголовок — нужная вам политика. Выключить весь кусок — `false`.

### originAgentCluster

Пишет `Origin-Agent-Cluster: ?1` и просит браузер изолировать agent cluster по источнику. По умолчанию включено. У этой позиции нет объектной формы, только `true` / `false` (не передать — значит включено).

```typescript
helmet({
  originAgentCluster: false,
});
```

Обычно оставляйте умолчание. После выключения заголовок в ответе больше не появляется.

### referrerPolicy

Пишет `Referrer-Policy` и решает, сколько сведений об источнике браузер шлёт при переходе или загрузке подресурсов. По умолчанию включено, политика `no-referrer` (ничего не слать).

Когда партнёру для статистики нужен домен источника, умолчание слишком строгое. Можно сменить на `'strict-origin-when-cross-origin'` и похожие:

```typescript
helmet({
  referrerPolicy: {
    policy: 'strict-origin-when-cross-origin', // [!code highlight]
  },
});
```

`policy` может быть и массивом, с откатом в порядке, который понимает браузер, например `['no-referrer', 'strict-origin']`. Выключить весь кусок — `false`.

Допустимые токены: `'no-referrer'`, `'no-referrer-when-downgrade'`, `'same-origin'`, `'origin'`, `'strict-origin'`, `'origin-when-cross-origin'`, `'strict-origin-when-cross-origin'`, `'unsafe-url'`.

`'unsafe-url'` отдаёт третьей стороне полный URL (в query может быть token). Когда статистике нужен источник, лучше более строгая политика семейства origin.

### strictTransportSecurity

Пишет `Strict-Transport-Security` (HSTS) и говорит браузеру: следующие визиты на этот сайт сразу идут по HTTPS. По умолчанию включено. `maxAge` — `31536000` секунд (год), и включён `includeSubDomains`.

Если сайт ещё не весь на HTTPS, или часть поддоменов всё ещё отдаёт HTTP, умолчание запирает пользователей на HTTPS, и HTTP-поддомены перестают открываться. Сначала выключите HSTS или выключите `includeSubDomains`.

```typescript
helmet({
  strictTransportSecurity: false,
});
```

Для тонкой настройки передайте объект. **`maxAge` в секундах**, не в миллисекундах и не строкой длительности вроде `'1 hour'`:

```typescript
helmet({
  strictTransportSecurity: {
    maxAge: 15552000, // [!code highlight]
    includeSubDomains: true,
    preload: false,
  },
});
```

| Поле | Что делает | По умолчанию |
| --- | --- | --- |
| `maxAge` | Секунды, которые браузер помнит «нужен HTTPS», от 0 примерно до 100 лет | `31536000` |
| `includeSubDomains` | Принуждать ли поддомены тоже к HTTPS | `true` |
| `preload` | Заявлять ли включение в список HSTS preload браузера | не писать — не добавлять |

Старое имя `hsts` — та же опция, что `strictTransportSecurity`; пишите только одно. Если написать оба, создание middleware бросит ошибку.

На локальном `http://localhost` браузер обычно игнорирует заголовок HSTS, поэтому на вашей машине эффект может быть не виден; как только откроете HTTPS-домен, браузер запомнит. Включить длинный `maxAge` до того, как сайт весь на HTTPS, делает откат на HTTP болезненным. Имена полей `maxage` или `includeSubdomains` сразу бросают ошибку.

### xContentTypeOptions

Пишет `X-Content-Type-Options: nosniff`, чтобы браузер не угадывал MIME по содержимому. По умолчанию включено. Объектной формы нет. Старое имя — `noSniff`; из `noSniff` и `xContentTypeOptions` пишите только одно.

```typescript
helmet({
  xContentTypeOptions: false,
});
```

После выключения заголовок больше не появляется. Оставляйте умолчание, если нет очень особой совместимости.

### xDnsPrefetchControl

Пишет `X-DNS-Prefetch-Control` и решает, заранее ли браузер резолвит домены на странице. По умолчанию включено, значение `off` (prefetch не разрешён).

Когда хотите, чтобы браузер заранее резолвил сторонние домены для следующих переходов, поставьте `allow` в `true`; заголовок станет `on`:

```typescript
helmet({
  xDnsPrefetchControl: {
    allow: true, // [!code highlight]
  },
});
```

Старое имя — `dnsPrefetchControl`; пишите только одно. Выключить весь кусок — `false`; тогда заголовок не пишется.

### xDownloadOptions

Пишет `X-Download-Options: noopen` для старого IE: после загрузки не открывать файл в контексте сайта. По умолчанию включено. Объектной формы нет. Старое имя — `ieNoOpen`.

```typescript
helmet({
  xDownloadOptions: false,
});
```

Современные браузеры этот заголовок в основном игнорируют; оставить умолчание почти ничего не стоит.

### xFrameOptions

Пишет `X-Frame-Options` и ограничивает, можно ли встроить страницу в iframe. По умолчанию включено, `action` равен `'sameorigin'` (встраивать могут только страницы того же источника).

Чтобы совсем запретить встраивание, поставьте `'deny'`. Когда бизнес должен встраиваться названным сайтом, одного этого заголовка мало; ещё нужен CSP `frame-ancestors`.

```typescript
helmet({
  xFrameOptions: {
    action: 'deny', // [!code highlight]
  },
});
```

Старое имя — `frameguard`; пишите только одно. Выключить весь кусок — `false`. Если админка сама ставит в iframe страницу того же источника, а вы написали `deny`, внутренняя страница будет пустой. После правки проверьте, `DENY` в заголовке или `SAMEORIGIN`.

### xPermittedCrossDomainPolicies

Пишет `X-Permitted-Cross-Domain-Policies` и ограничивает Adobe Flash / PDF и похожее в чтении файлов кросс-доменной политики на сайте. По умолчанию включено, `permittedPolicies` равен `'none'`.

```typescript
helmet({
  xPermittedCrossDomainPolicies: {
    permittedPolicies: 'none', // [!code highlight]
  },
});
```

`permittedPolicies` ещё может быть `'master-only'`, `'by-content-type'` или `'all'`. Старое имя — `permittedCrossDomainPolicies`. Современным сайтам `'all'` почти не нужен; оставляйте `'none'`. Выключить весь кусок — `false`.

### xPoweredBy

Убирает `X-Powered-By` из ответа, чтобы меньше утекало «какой это фреймворк». По умолчанию включено (заголовок удаляется). Объектной формы нет. Старое имя — `hidePoweredBy`.

```typescript
helmet({
  xPoweredBy: false,
});
```

После выключения Helmet больше не удаляет `X-Powered-By`. Если ваш стек этот заголовок и так не писал, в Network его и не было.

### xXssProtection

Пишет `X-XSS-Protection: 0` и явно выключает устаревший XSS-фильтр, который иногда только мешает. Настоящая защита от XSS — CSP и экранирование вывода. По умолчанию включено. Объектной формы нет. Старое имя — `xssFilter`.

```typescript
helmet({
  xXssProtection: false,
});
```

Оставляйте умолчание. Не рассчитывайте, что эта позиция сама остановит XSS.

## Повесьте вместе с CORS и UI документации

Когда есть кросс-доменный фронт и UI документации, частый порядок: CORS → Helmet → UI документации → маршруты:

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { helmet } from '@aomex/helmet';
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors(),
    helmet({
      // Если локальную документацию режет CSP, сначала выключите; в проде включите по списку ресурсов
      contentSecurityPolicy: process.env.NODE_ENV === 'production',
    }),
    swaggerUI({ openapi: './openapi.json' }),
    routers('./src/routers'),
  ],
});
```

Установка и монтирование UI документации — в [Swagger UI](/ru/openapi/swagger-ui) и [Redoc UI](/ru/openapi/redoc-ui). Вход по Cookie ещё требует [CSRF](/ru/web/security/csrf).

После правки откройте в браузере страничный маршрут и JSON API; в Network у обоих должны быть безопасные заголовки. Если скрипты документации не стартуют, сначала смотрите в консоли ошибки CSP.

CORS — на странице [CORS](/ru/web/middleware/cors); куда вешать middleware — в [Middleware](/ru/core/middleware).
