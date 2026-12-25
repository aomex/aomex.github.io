---
outline: deep
---

# Переменные окружения

**Переменные окружения** — набор пар «имя → строка», которые операционная система передаёт процессу Node. Адрес базы, порт и секреты сторонних сервисов не пиши в исходники: положи их в окружение до старта, а программа прочитает. В Node эта таблица — `process.env`. При локальной разработке пары часто лежат в `.env` в корне проекта, и стартовый скрипт их подхватывает (в скрипте `aomex` из скаффолда уже есть `--env-file-if-exists=.env`).

`createEnvReader` привязывает карту Env (обычно `process.env`): при чтении ключи дополняются, отсутствие обязательного ключа сразу бросает ошибку. Так проще проверять, чем разбрасывать `process.env.XXX!`. Импорт из `@aomex/common`, отдельный пакет не нужен. Если проект уже поднят через [быструю установку](/ru/starting/installation), скаффолд обычно уже записал `src/configs/`. DSN, webhook и похожие секреты часто читают тем же способом, см. [логирование](/ru/core/logger).

## Сначала напиши чтение, которое можно запустить

Скаффолд кладёт чтение окружения в `src/configs/shared.ts` (и в файлы сред). Если файла нет, **создай** его. Сначала используй все три способа чтения:

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

| Вызов | Если значения нет | Когда использовать |
| --- | --- | --- |
| `env(name)` | бросает ошибку (обязательный) | без него процесс не должен стартовать, например URL базы |
| `env(name, defaultValue)` | возвращает значение по умолчанию | локально можно не задавать, например порт |
| `env.optional(name)` | возвращает `undefined` | флаги функций, необязательные токены |

Значения возвращаются **как есть**: без разбора строк и без `Number()`. В `process.env` все значения — строки, поэтому тип `port` остаётся `string`. Нужно число — преобразуй сам:

```typescript
export const httpPort = Number(env('PORT', '3000'));
```

Пустая строка `''` **не считается отсутствием**: при `PORT=` вызов `env('PORT', '3000')` вернёт `''` и не подставит `'3000'`. Читаются только собственные свойства переданного `source`; отката к другому `process.env` нет.

## Подключи .env и запусти

В корне проекта **создай** `.env` (не коммить в git):

```bash
DATABASE_URL=mysql://root:pass@127.0.0.1:3306/app
PORT=3000
```

Проверь, что команда старта в `package.json` загружает `.env` (скаффолд это уже делает). Затем:

```bash
pnpm start
```

Если `DATABASE_URL` нет, а код вызывает `env('DATABASE_URL')`, процесс упадёт на чтении конфига. Текст похож на «Отсутствует переменная окружения: DATABASE_URL». Это срабатывает раньше, чем подключение к базе с пустым адресом.

Если локально хочешь не писать `PORT`, используй чтение с значением по умолчанию. В проде задавай значение явно из оркестратора; не рассчитывай на «что случайно оказалось на этой машине».

## Задай типы ключей

У `process.env` тип `string | undefined`. Чтобы ограничить ключи таблицей, передай карту Env в `createEnvReader`:

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

type Env = {
  DATABASE_URL: string;
  PORT: number;
  FLAG?: boolean;
  API_TOKEN?: string;
};

const env = createEnvReader<Env>(process.env);

env('DATABASE_URL'); // string, без значения — ошибка
env('PORT', 3000); // number
env.optional('FLAG'); // boolean | undefined
env.optional('API_TOKEN'); // string | undefined
```

Тогда ключи можно брать только из таблицы. Тип значения по умолчанию тоже должен совпадать с картой: `env('PORT', '3000')` даст ошибку типов. В рантайме по-прежнему возвращается фактическое значение из `source`: карта ограничивает **как читать**, но не превращает строки окружения в числа. Чтобы получить число из `process.env`, по-прежнему нужен `Number(...)`, либо в тестах привяжи обычный объект, как ниже.

Скаффолд оставляет `PORT` в таблице как `string`, а потом конвертирует через `Number(...)`:

```typescript
import process from 'node:process';
import { createEnvReader } from '@aomex/common';

const env = createEnvReader<{
  NODE_ENV?: 'development' | 'production' | 'integration';
  PORT?: string;
}>(process.env);

export const environment = env('NODE_ENV', 'development');
export const http_port = Number(env('PORT', '3000'));
```

Секреты читай в файлах сред. Например, для разработки обязателен адрес базы:

```typescript
// src/configs/development.ts
import { createEnvReader } from '@aomex/common';

const secrets = createEnvReader<{
  DATABASE_URL: string;
}>(process.env);

export const development = {
  database: secrets('DATABASE_URL'), // [!code highlight]
};
```

Хост и пароль Redis на странице [кэш](/ru/core/cache) и учётки [Kafka](/ru/core/kafka) читаются из env так же.

## В тестах привяжи обычный объект

При проверке кода или локальных заглушках не обязательно менять настоящий `process.env`. Привяжи обычный объект. Тогда значения могут быть number / boolean — как в переданном объекте:

```typescript
import { createEnvReader } from '@aomex/common';

const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
env('NAME'); // 'aomex'
env.optional('MISSING'); // undefined
```

`env('MISSING')` бросает ошибку. При проверке отсутствия обязательного ключа утверждай, что вызов бросает.
