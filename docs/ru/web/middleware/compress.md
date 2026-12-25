---
outline: deep
---

# Сжатие ответа

Когда API отдаёт большой JSON, отчёт или текст, body можно ужать, прежде чем отправлять в браузер: меньше трафика, на слабой сети результат появляется быстрее. Браузер в запросе шлёт `Accept-Encoding` и говорит, какие алгоритмы умеет распаковать; сервер выбирает один, сжимает и пишет `Content-Encoding` в заголовки ответа.

`compress()` из `@aomex/compress` как раз этим занимается. Частые алгоритмы: gzip, Brotli (`br` в заголовке), zstd, deflate. Если клиент поддерживает все, приоритет такой: **zstd → br → gzip → deflate**.

**В проде сначала сжимайте на Nginx или CDN** (у Nginx часто пишут `gzip on;`; для Brotli нужен отдельный модуль). Сжатие ест CPU, шлюзу это ближе. Вешайте `compress()` в приложении, только когда ходите в Node напрямую, впереди нет reverse proxy, или шлюз пока не умеет какой-то кодировки. Приложение и шлюз не должны сжимать один и тот же ответ. У вас уже есть работающее [Web-приложение](/ru/web/) и маршрут, который возвращает JSON. `mount` — это как повесить middleware на `WebApp` по порядку; если это ново, сначала [Middleware](/ru/core/middleware).

В корне проекта выполните:

```bash
pnpm add @aomex/compress
```

## Сначала повесьте и проверьте заголовки на большом JSON

Убедившись, что край **не** сжимает тот же ответ, повесьте `compress()` в `mount` в `src/web.ts`. Middleware ждёт, пока следующие маршруты запишут body, и по `Accept-Encoding` решает, сжимать ли. Бизнес по-прежнему вызывает `ctx.send`; в action не нужно проверять gzip.

```typescript
// src/web.ts
import { compress } from '@aomex/compress';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [
    compress(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Удобный порядок: access log и [время ответа](/ru/web/middleware/response-time) спереди; `compress()` ближе к маршрутам, чтобы увидеть итоговый body. Если повесить **после** `routers`, маршрут уже отправил ответ, сжатие не доходит до хода, в заголовках не будет `Content-Encoding`.

По умолчанию body меньше примерно 1024 байт не сжимается. Для проверки верните JSON явно больше 1KB. Откройте или создайте `src/routers/demo.router.ts`:

```typescript
// src/routers/demo.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/demo/large', { // [!code focus:8]
  action: async (ctx) => {
    const items = Array.from({ length: 80 }, (_, i) => {
      return { id: i, name: `item-${i}`, note: 'compress-demo-padding' };
    });
    ctx.send({ items });
  },
});
```

Запустите приложение (скаффолд обычно использует `pnpm start`):

```bash
curl -i -H 'Accept-Encoding: gzip' http://localhost:3000/demo/large
```

При успехе в заголовках ответа есть:

```http
Content-Encoding: gzip
Vary: Accept-Encoding
```

`curl` по умолчанию не всегда объявляет gzip; в запросе выше добавлен `Accept-Encoding`. Если клиент не принимает никакой кодировки, даже большой body не сжимается; при этом всё равно видно `Vary: Accept-Encoding`. В панели Network браузера колонка Size у того же запроса после сжатия обычно меньше несжатого объёма.

`compress()` даёт следующим маршрутам писать `ctx.needCompress`: `true` значит этот ответ обязательно попытаться сжать, `false` — этот не сжимать. Если не писать, решение по порогу, типу и возможностям клиента.

Эти случаи **не** сжимаются (в заголовках нет `Content-Encoding`, либо остаётся кодировка, которую вы уже поставили):

- нет body, или у статуса нет тела (например 204)
- запросы HEAD
- в ответе уже есть `Content-Encoding` (например статика уже отдала заранее сжатую копию)
- в `Cache-Control` есть `no-transform`
- Content-Type — `text/event-stream` ([SSE](/ru/web/sse)). Даже `ctx.needCompress = true` не сожмёт, чтобы поток событий не копился в один кусок перед отправкой

Картинки вроде `image/png` по умолчанию не сжимаются. Бинарная загрузка с Content-Type `application/octet-stream` по умолчанию считается сжимаемой; если не хотите, используйте `filter` ниже или на этом маршруте поставьте `ctx.needCompress = false`.

Если Nginx / CDN уже делает gzip или Brotli, повесить `compress()` в приложении может не уменьшить объём, зато CPU и задержка посчитаются дважды. Оставьте сжатие в одном месте.

## Не сжимать маленькие ответы: `threshold`

`threshold` — «body должен быть хотя бы такого размера, чтобы сжимать». Крошечный JSON после сжатия часто становится больше или почти не экономит, а CPU всё равно тратится.

- По умолчанию: `1024`. Число или строка без единицы измеряются в **байтах**. Можно писать и `'4kb'`, `'23kb'`, `'1mb'`.
- Для выгрузок и больших списков порог можно поднять. Уменьшайте, только когда уверены, что маленькие ответы тоже стоит сжимать (редко).
- Размер проверяется только у **непотоковых** body. Потоки файлов и потоки неизвестной длины этот порог не проходят.
- При `ctx.needCompress = true` порог пропускается.

Откройте `src/web.ts` и добавьте порог к уже повешенному `compress()`:

```typescript
compress(), // [!code --]
compress({ // [!code ++]
  threshold: '4kb', // [!code ++]
}), // [!code ++]
```

Ударьте API примерно на 2KB: `Content-Encoding` не должно быть. Верните порог к значению по умолчанию или `'1kb'`; тот же запрос снова должен показать заголовок сжатия.

Слишком большой порог (например `'10mb'`) значит, что обычные списки никогда не сжимаются. Неразбираемая единица может упасть при старте или на первом сжатии; ориентируйтесь на подсказки типов и пишите вроде `'4kb'`.

## Сжимать только часть ответов: `filter`

`filter` по Content-Type ответа решает, сжимать ли. Сжатие продолжается, только если функция вернула `true`.

- По умолчанию: решение через [compressible](https://www.npmjs.com/package/compressible) (текст, JSON, JavaScript и похожее — сжимаемые; обычные картинки и видео — нет).
- Свою функцию пишите, когда хотите только JSON, пропустить остальной текст, или когда `application/octet-stream` по умолчанию считается сжимаемым, а ваш скачивающий API сжимать не должен.
- При `ctx.needCompress = true` **`filter` не спрашивают**. `ctx.needCompress = false` пропускает весь ответ и тоже не спрашивает `filter`.

```typescript
compress({
  threshold: '2kb',
  filter: (contentType) => { // [!code highlight]
    return contentType.includes('json') || contentType.startsWith('text/');
  },
}),
```

Большой JSON-API всё ещё должен нести `Content-Encoding`. Если маршрут ставит тип `application/javascript`, функция выше его не сожмёт. Если `filter` перевёрнут (для того, что надо сжать, вернулся `false`), Size в Network не уменьшится, и `Content-Encoding` не будет.

## Принудительно включить или выключить на одном маршруте

Для выхода, который общее правило не покрывает, меняйте **этот action**. Не переписывайте общий `filter` из-за одного маршрута.

Принудительное сжатие (даже ниже `threshold`). Откройте `src/routers/demo.router.ts` и добавьте:

```typescript
router.get('/demo/small-but-compress', {
  action: async (ctx) => {
    ctx.needCompress = true; // [!code highlight]
    ctx.send({ ok: true, note: 'short body' });
  },
});
```

Если в автодополнении нет `needCompress`, сначала убедитесь, что `compress()` действительно стоит в глобальном `mount`, и что вы сделали `WebApp.Infer`, как в [точке входа приложения](/ru/web/). Если типов всё ещё нет, можно написать:

```typescript
import type { CompressProps } from '@aomex/compress';

(ctx as typeof ctx & CompressProps).needCompress = true;
```

Загрузка или свой поток, который сжимать не надо:

```typescript
router.get('/demo/raw', {
  action: async (ctx) => {
    ctx.needCompress = false; // [!code highlight]
    ctx.send({ items: ['still-json-but-do-not-compress'] });
  },
});
```

После `needCompress = false` даже большой body и клиент с gzip не должны показывать `Content-Encoding`. Если поставили `true`, а сжатия всё нет, сначала проверьте SSE, HEAD, уже стоящую кодировку или клиента, который не объявил поддерживаемый алгоритм.

SSE по умолчанию уже пропускается, обычно `needCompress` писать не нужно. Другие длинные потоки с кадрами, которые вы не хотите копить в буфер, на этом маршруте всё равно лучше ставить в `false`.

## Выключить алгоритм или сменить параметры сжатия

`zstd`, `br`, `gzip` и `deflate` каждый управляют одним алгоритмом:

- Не писать: включено, с параметрами этого алгоритма по умолчанию (у Brotli качество ближе к быстрому, чтобы не забивать CPU).
- Написать `false`: выключить этот алгоритм. Если клиент принимает только выключенный вами алгоритм, берётся следующий, который он ещё поддерживает; если не осталось ни одного — body не сжимается.
- Передать объект: параметры уходят в сжатие Node. Поля совпадают с [Node.js zlib](https://nodejs.org/api/zlib.html). Если не уверены, оставьте значения по умолчанию и начните с выключения алгоритма.

Выключайте, когда край уже делает Brotli и в Node нужен только gzip, или когда у какого-то клиента баг с одним алгоритмом. Параметры крутите мелкими шагами, когда у CPU или размера есть явная цель. Слишком высокое качество замедляет ответ.

Оставить только gzip, выключить Brotli и zstd:

```typescript
compress({
  threshold: '4kb',
  br: false, // [!code highlight]
  zstd: false, // [!code highlight]
}),
```

Даже при `Accept-Encoding: br, gzip` вы должны увидеть `Content-Encoding: gzip`, а не `br`.

Чуть подкрутить уровень gzip (большее число обычно меньше и медленнее; диапазон смотрите в документации Node):

```typescript
import zlib from 'node:zlib';
import { compress } from '@aomex/compress';

compress({
  gzip: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

Качество Brotli лежит в `params`; перед правкой тоже сверьтесь с документацией Node:

```typescript
import zlib from 'node:zlib';

compress({
  br: { // [!code focus:5]
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
    },
  },
}),
```

У zstd и deflate тот же вид включения: `zstd: false`, `deflate: false`. Объект берёт параметры алгоритма по умолчанию, дальше меняйте поля по документации Node:

```typescript
compress({
  zstd: false,
  deflate: false,
}),
```

```typescript
import zlib from 'node:zlib';

compress({
  zstd: {},
  deflate: { // [!code focus:3]
    level: zlib.constants.Z_BEST_SPEED,
  },
}),
```

Если все четыре алгоритма поставить в `false`, middleware всё равно пишет `Vary: Accept-Encoding`, но `Content-Encoding` так и не появится. Это не то же самое, что «compress не повешен», и трафик всё равно не экономится.

## Вместе с ETag и статикой

Если [статические файлы](/ru/web/middleware/serve-static) уже отправили `.gz` / `.br` из каталога, в ответе будет `Content-Encoding`, и `compress()` в приложении пропустит тело, чтобы не сжимать второй раз.

Вместе с [ETag](/ru/web/middleware/etag) сжатие переписывает body. После смены порядка монтирования живым запросом проверьте две вещи: даёт ли `If-None-Match` по-прежнему 304, и стал ли размер меньше.

Локально при прямом доступе к Node можно повесить `compress()`. В проде с Nginx / CDN сжимайте на краю, в приложении снова не вешайте. Если край пока не умеет, подумайте о сжатии в приложении и выключите тот же модуль на шлюзе.
