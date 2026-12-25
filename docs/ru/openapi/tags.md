---
outline: deep
---

# Теги

OpenAPI группирует API по **тегам** в боковой панели страницы документации. «User» и «Order» слева в Swagger / Redoc / Scalar — это теги. Когда aomex сканирует маршруты, он вешает теги на каждый API. Если ты их не написал, по умолчанию берётся **часть имени файла маршрута до первой точки**. `user.router.ts` станет `user`; сайдбар читается, но если это не совпадает с именем домена, всё равно лучше указать явно.

После `tags: ['User']` на группе пользовательских API и повторной генерации контракта слева в UI появится эта группа. Тексты групп и скрытие внутреннего маршрута тоже на этой странице.

Как писать маршруты: [маршруты API](/ru/web/router). Шаги генерации: [генерация OpenAPI](/ru/openapi/); какую страницу выбрать: [как выбрать UI документации](/ru/openapi/choose-ui). При генерации передавай тот же `app`, что и в проде (экземпляр `WebApp`); второй `mount` руками не пиши.

## Повесь тег один раз на Router

Для API из одного файла и одного бизнес-домена напиши теги один раз на `new Router`. Этот `docs` сливается в каждый маршрут файла.

Открой `src/routers/user.router.ts` (нет файла — создай):

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ // [!code focus:4]
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/', {
  docs: { summary: 'Список пользователей' },
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  docs: { summary: 'Карточка пользователя' },
  action: async (ctx) => {
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

Проверь, что `src/web.ts` уже делает `export const app`, и в `mount` есть `routers('./src/routers')`. Сгенерируй по [генерации OpenAPI](/ru/openapi/) или обнови страницу после того, как повесил UI документации.

Оба маршрута в документации должны оказаться в группе **User**. Если теги не писать и файл называется `user.router.ts`, тег по умолчанию — `user` (генератор отбрасывает всё начиная с первой `.`). Для файла бизнес-домена напиши имя, которое хочешь видеть в сайдбаре.

После `pnpm start` сами API от тегов не зависят: [http://localhost:3000/users](http://localhost:3000/users) по-прежнему вернёт `[]`. Теги влияют только на группировку в документации.

## Переопредели или дополни на одном маршруте

`docs` на уровне метода — поверхностное слияние с уровнем Router: более поздние поля перезаписывают ранние. Если меняешь только `summary`, `tags` с Router остаются. Если метод тоже пишет `tags`, они **целиком заменяют** теги Router; два массива сами не склеиваются.

Кросс-доменный API (и заказ, и экспорт) кладёт несколько имён в один массив:

```typescript
// src/routers/order.router.ts
import { Router } from '@aomex/web';

export const router = new Router({
  prefix: '/orders',
  docs: { tags: ['Order'] },
});

router.get('/export', {
  docs: { // [!code focus:4]
    tags: ['Order', 'Export'],
    summary: 'Экспорт заказов',
  },
  action: async (ctx) => {
    ctx.send('ok');
  },
});
```

После повторной генерации `GET /orders/export` появится и в **Order**, и в **Export**. Если метод пишет `tags: ['Export']` и забывает `'Order'`, этот API пропадёт из группы Order.

## Напиши текст на самом теге

`tags: ['User']` на маршруте даёт только **имя**. Чтобы добавить введение под группой на странице документации (Markdown поддерживается), объяви элемент с тем же именем в `docs.tags` у `generateOpenapi`. Console-запись `openapi({ docs })` использует те же поля.

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: {
    openapi: '3.2.1',
    info: { title: 'My API', version: '1.0.0' },
    tags: [ // [!code highlight]
      {
        name: 'User',
        description:
          'Пользователи и профили.\n\n- Пагинация списка начинается с **1**\n- 404 на карточке значит, что записи нет',
      },
      { name: 'Order', description: 'Оформление и исполнение заказов' },
    ],
  },
});
```

После генерации имена, которые есть на маршрутах, но ещё не объявлены в `docs.tags`, дописываются в документ (только `name`, без description). Чтобы управлять текстом или порядком групп, сначала перечисли обычные группы в `docs.tags`. `name` должен совпадать со строкой на маршруте точно; другой регистр даст две группы.

Длинный Markdown: [тексты Markdown](/ru/openapi/markdown).

Как проверить успех: открой UI документации, кликни **User** слева; под заголовком должно появиться написанное введение. Если введения нет, сначала сверь, что `name` совпадает с тегами маршрута, затем убедись, что UI читает только что сгенерированный контракт.

## Маршруты, которые не попадают в документацию

Если маршрут не должен входить в контракт, поставь `docs: { showInOpenapi: false }`. Например маршрут, который сам отдаёт `/openapi.json`. Его теги не попадают в список использованных, поэтому из-за этого маршрута не появится пустая лишняя группа.

```typescript
// src/routers/openapi.router.ts
import { generateOpenapi } from '@aomex/openapi-generator';
import { Router } from '@aomex/web';
import { app } from '@/web';

export const router = new Router();

router.get('/openapi.json', {
  docs: { // [!code focus:5]
    showInOpenapi: false,
    summary: 'Спецификация OpenAPI (только внутри)',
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

Даже с `tags: ['Meta']` этот маршрут не попадёт в контракт и не создаст группу **Meta**. После `pnpm start` по-прежнему можно открыть [http://localhost:3000/openapi.json](http://localhost:3000/openapi.json) и получить JSON; в сайдбаре UI документации его просто нет.

Как писать длинные тексты: [тексты Markdown](/ru/openapi/markdown). Чтобы увидеть группировку в браузере, открой [Swagger UI](/ru/openapi/swagger-ui) · [Redoc UI](/ru/openapi/redoc-ui) · [Scalar UI](/ru/openapi/scalar-ui).
