---
outline: deep
---

# Переменные окружения

`createEnvReader` привязывает карту Env (обычно `process.env`). При чтении ключи дополняются; отсутствие обязательного ключа сразу бросает ошибку — удобнее, чем разбросанные `process.env.XXX!`. Импорт из `@aomex/common`, отдельный пакет не нужен.

Скаффолд читает окружение в `src/configs/shared.ts` (и в файлах сред). Ниже тот же API и три способа чтения:

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

Три способа чтения:

| Вызов                     | Если нет значения                |
| ------------------------- | -------------------------------- |
| `env(name)`               | бросает ошибку (обязательный)    |
| `env(name, defaultValue)` | возвращает значение по умолчанию |
| `env.optional(name)`      | возвращает `undefined`           |

Значения возвращаются **как есть** — без разбора строк и `Number()`. Пустая строка `''` не считается отсутствием. Читаются только собственные свойства переданного `source`; отката к другому `process.env` нет.

## Типы для ключей

У `process.env` тип `string | undefined`. Чтобы трактовать `PORT` как `number`, а опциональный флаг как `boolean`, передайте карту Env в `createEnvReader`:

```typescript
type Env = {
  DATABASE_URL: string;
  PORT: number;
  FLAG?: boolean;
  API_TOKEN?: string;
};

const env = createEnvReader<Env>(process.env);

env('DATABASE_URL'); // string; без значения — ошибка
env('PORT', 3000); // number
env.optional('FLAG'); // boolean | undefined
env.optional('API_TOKEN'); // string | undefined
```

Доступны только объявленные ключи; тип значения по умолчанию должен совпадать с картой — `env('PORT', '3000')` даст ошибку типов. В рантайме по-прежнему возвращается фактическое значение из `source`; карта ограничивает только **способ чтения** и не приводит строки окружения к number.

Для тестов и локальных заглушек можно привязать обычный объект:

```typescript
const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
```

## Дальше

- [Логирование](/ru/core/logger) (DSN, webhook и другие секреты часто берут из env)
- [Быстрая установка](/ru/starting/installation) (как поднимается проект из скаффолда)
