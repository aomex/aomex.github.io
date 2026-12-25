---
outline: deep
---

# Пользовательский валидатор

Встроенные `rule.email()`, `rule.uuid()` закрывают частые формы. Табельный номер, номер с контрольной цифрой, внутренний код перечисления в проекте снова появляются в body, query, schema и OpenAPI. Каждый раз писать `rule.string().match(/^E\d{6}$/)` можно, но тексты ошибок разъедутся, в документации останется обычная строка, а при смене правила придётся искать по всему репозиторию.

Эта страница ведёт вас к первому `rule.employeeId()`: проверка, тип и документация в одном месте. Разовые поля можно оставить на [списке валидаторов](/ru/validators/builtins) плюс [общих цепочках](/ru/validators/chain). Сначала научитесь вешать `body()` — [валидаторы](/ru/validators/) и [тело запроса](/ru/web/body).

Когда закончите, маршрут будет выглядеть так:

```typescript
mount: [body({ employeeId: rule.employeeId() })];
```

Корректный табельный номер доходит до action, некорректный даёт **422**. Тип поля — `string`.

Пользовательский валидатор должен сразу подключить рантайм-проверку, цепочные типы TypeScript и короткое имя `rule.employeeId()`. Если не хватает одного куска, позже застрянете на schema или маршруте. Ниже — в этом порядке.

## Написать проверку, которую можно запустить

Создайте `src/validators/employee-id.validator.ts`. Пока только рантайм: годное значение принять, негодное — объяснить причину.

```typescript
// src/validators/employee-id.validator.ts
import { Validator, ValidateResult } from '@aomex/common';

export class EmployeeIdValidator<T = string> extends Validator<T> { // [!code focus:12]
  protected validateValue(
    value: unknown,
    _key: string,
    label: string,
  ): ValidateResult.Any<string> {
    if (typeof value !== 'string' || !/^E\d{6}$/.test(value)) {
      return ValidateResult.deny(`${label} должен быть табельным номером: E и 6 цифр`);
    }
    return ValidateResult.accept(value);
  }
}
```

`validateValue` — проверка, которую вы реализуете:

- `value` — сырое значение от клиента
- `label` — имя поля, удобно вставить в фразу ошибки
- `ValidateResult.accept(value)` — успех; дальше используют значение, которое вы здесь вернули (можно нормализовать, например привести `E` к верхнему регистру)
- `ValidateResult.deny('...')` — отказ; строка попадёт в список ошибок. На Web-маршруте это обычно становится **422**

Сначала прогоните единичную проверку через [ручную валидацию](/ru/validators/validate), HTTP не нужен. Создайте `src/scripts/check-employee-id.ts`:

```typescript
import { validate } from '@aomex/common';
import { EmployeeIdValidator } from '@/validators/employee-id.validator';

const ok = await validate('E123456', new EmployeeIdValidator()); // [!code highlight]
console.log(ok);

try {
  await validate('bad', new EmployeeIdValidator());
} catch (error) {
  console.error(error);
}
```

В корне проекта выполните:

```bash
node --import tsx/esm src/scripts/check-employee-id.ts
```

Первая строка должна напечатать `E123456`. Затем `'bad'` бросит ошибку, и в тексте будет ваша фраза «должен быть табельным номером: E и 6 цифр».

Если `accept` вернул значение, которое не совпадает с проверкой (например проверяли строку, а вернули число), типы и бизнес дальше разъедутся. Если в `deny` передать пустую строку, клиенту будет трудно прочитать причину.

## Чтобы цепочные методы появились в типах

`optional` / `default` / `transform` и другие методы базового класса для вашего подкласса нужно снова объявить как публичные. Без этих `declare public` после цепочки тип легко падает обратно к базе, и подсказки редактора тоже пропадают. Реализация уже в базе; вам достаточно скопировать объявления по образцу встроенного `rule.string()`.

Откройте `src/validators/employee-id.validator.ts` и замените на:

```typescript
// src/validators/employee-id.validator.ts
import { Validator, ValidateResult } from '@aomex/common'; // [!code --]
import { // [!code ++]
  Validator, // [!code ++]
  ValidateResult, // [!code ++]
  type TransformedValidator, // [!code ++]
} from '@aomex/common'; // [!code ++]

export declare namespace EmployeeIdValidator { // [!code ++]
  export interface Options<T> extends Validator.Options<T> {} // [!code ++]
} // [!code ++]

export class EmployeeIdValidator<T = string> extends Validator<T> {
  declare protected config: EmployeeIdValidator.Options<T>; // [!code ++]

  declare public docs: ( // [!code ++]
    docs: Validator.PartialOpenAPISchema, // [!code ++]
    mode?: Validator.DocumentMergeMode, // [!code ++]
  ) => this; // [!code ++]
  declare public optional: () => EmployeeIdValidator<T | Validator.TOptional>; // [!code ++]
  declare public required: () => EmployeeIdValidator< // [!code ++]
    Exclude<T, Validator.TOptional> // [!code ++]
  >; // [!code ++]
  declare public nullable: () => EmployeeIdValidator<T | null>; // [!code ++]
  declare public default: ( // [!code ++]
    value: Validator.ParameterOrFn<T>, // [!code ++]
  ) => EmployeeIdValidator<T | Validator.TDefault>; // [!code ++]
  declare public refine: ( // [!code ++]
    check: Validator.RefineCheck<T>, // [!code ++]
    message?: Validator.RefineMessage<T>, // [!code ++]
  ) => EmployeeIdValidator<T>; // [!code ++]
  declare public transform: <T1>( // [!code ++]
    fn: Validator.TransformFn<T, T1>, // [!code ++]
  ) => TransformedValidator<T1>; // [!code ++]

  declare protected copy: () => EmployeeIdValidator<T>; // [!code ++]

  protected validateValue(
    value: unknown,
    _key: string,
    label: string,
  ): ValidateResult.Any<string> {
    if (typeof value !== 'string' || !/^E\d{6}$/.test(value)) {
      return ValidateResult.deny(`${label} должен быть табельным номером: E и 6 цифр`);
    }
    return ValidateResult.accept(value);
  }
}
```

Эти объявления соответствуют цепочкам, которые вы потом пишете в бизнесе:

| Объявление | Что потом можно писать |
| --- | --- |
| `docs` | `rule.employeeId().docs({ description: 'Табельный номер' })` |
| `optional` / `required` | Поле можно пропустить или снова сделать обязательным |
| `nullable` | Разрешить `null` |
| `default` | Если не передали — табельный номер по умолчанию |
| `refine` | Ещё одна своя проверка |
| `transform` | После успеха привести к другой форме |

`declare protected copy` нужен, чтобы поздние свои цепочки (например `allowLowerE()`) при клонировании по-прежнему возвращали `EmployeeIdValidator`. Своей цепочки пока нет — всё равно напишите.

После этого в скрипте должно писаться `new EmployeeIdValidator().optional()`, и редактор больше не ругается, что `optional` нет. Если на классе забыли `declare public optional` и похожие объявления, после `.optional()` тип будет неверным, а подсказки пропадут.

## Зарегистрировать как rule.employeeId()

В бизнес-коде удобнее писать `rule.employeeId()`, а не каждый раз `new EmployeeIdValidator()`. Нужны оба шага:

1. `declare module '@aomex/common'` расширяет интерфейс `Rule`, иначе редактор не знает `rule.employeeId()`
2. `Rule.register('employeeId', EmployeeIdValidator)` — только тогда фабрика есть в рантайме

Допишите этот фрагмент в конец того же файла:

```typescript
import { Rule } from '@aomex/common';

declare module '@aomex/common' {
  export interface Rule {
    employeeId(): EmployeeIdValidator;
  }
}

Rule.register('employeeId', EmployeeIdValidator); // [!code highlight]
```

`Rule.register` вешает фабрику без аргументов. «Другой режим» делайте цепочным методом или конфигурацией по умолчанию; не ждите `rule.employeeId('v2')`. Встроенный `rule.uuid('v4')` написан на `Rule`, его не получают через `register`.

Написали только класс, без `register`: если модуль расширили вручную, типы могут выглядеть верно, а в рантайме будет `rule.employeeId is not a function`. Только `register` без `declare module`: запускается, но подсказок нет, поле легко становится широким типом.

Регистрация должна выполниться до любого `rule.employeeId()`. Обычно в начале файла schema пишут `import '@/validators/employee-id.validator'` или один раз импортируют в входе `src/web.ts` / `src/cli.ts`. Если `Rule.register` не выполнился до использования или schema не импортировала файл валидатора, снова будет `is not a function`.

## Добавить форму OpenAPI

При генерации документации API фреймворк спрашивает у валидатора описание поля. Перекройте `toDocument()`, и в документе появятся `pattern` и пример. Без этого в документации почти всегда обычный `string`.

`OpenAPI` импортируется из `@aomex/common`. Если путь экспорта в вашем проекте не совпадает с переходом по типу, ориентируйтесь на переход в редакторе.

Добавьте в класс:

```typescript
import type { OpenAPI } from '@aomex/common';

protected override toDocument(): OpenAPI.SchemaObject { // [!code focus:7]
  return {
    type: 'string',
    pattern: '^E\\d{6}$',
    example: 'E123456',
  };
}
```

Если на поле ещё написать `.docs({ description: 'Табельный номер сотрудника' })`, пояснение сольётся с формой отсюда. `toDocument()` влияет только на документацию и не меняет, кто проходит в рантайме.

Если `pattern` не совпадает с регулярным выражением рантайма, документация разрешит значения, которые API отвергнет 422, и стыковка разъедется. Без перекрытия `toDocument()` или если генерация не увидела маршрут с этим правилом, в документе останется обычный string.

## Повесить на schema и маршрут

Создайте `src/schemas/staff.schema.ts`:

```typescript
// src/schemas/staff.schema.ts
import '@/validators/employee-id.validator';
import { schema, rule } from '@aomex/common';

export const staffSchema = schema({
  employeeId: rule.employeeId(), // [!code highlight]
  name: rule.string().trim().length({ min: 1 }),
});
```

Затем повесьте на маршрут. Откройте или создайте `src/routers/staff.router.ts`:

```typescript
// src/routers/staff.router.ts
import { body, Router } from '@aomex/web';
import { staffSchema } from '@/schemas/staff.schema';

export const router = new Router();

router.post('/staff', { // [!code focus:6]
  mount: [body(staffSchema)],
  action: async (ctx) => {
    ctx.send(201, { id: ctx.body.employeeId });
  },
});
```

После старта сервиса (например `pnpm start`):

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"E123456","name":"Ada"}'
```

При успехе статус **201**, тело примерно `{ "id": "E123456" }`.

Затем некорректный табельный номер:

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"abc","name":"Ada"}'
```

Должен прийти **422**, текст — из фразы в `deny`. Если проект сгенерировал OpenAPI, у поля должны быть `pattern` и пример. Если корректный номер всё ещё 422, сначала проверьте, совпадают ли регулярное выражение и реальные номера, и называется ли поле тела `employeeId`.

## Ещё одна своя цепочка

Если нужно разрешить строчную `e`, добавьте свою цепочку так же, как встроенные `trim` / `min`: сначала `copy()` новый экземпляр, поменять конфигурацию, вернуть.

Сначала поле в `Options`, затем метод, и пусть `validateValue` читает этот переключатель:

```typescript
export declare namespace EmployeeIdValidator {
  export interface Options<T> extends Validator.Options<T> {
    allowLowerE?: boolean;
  }
}

allowLowerE(is: boolean = true): this { // [!code focus:5]
  const validator = this.copy();
  validator.config.allowLowerE = is;
  return validator;
}

protected validateValue(value: unknown, _key: string, label: string) {
  const pattern = this.config.allowLowerE ? /^[Ee]\d{6}$/ : /^E\d{6}$/;
  if (typeof value !== 'string' || !pattern.test(value)) {
    return ValidateResult.deny(`${label} должен быть табельным номером: E и 6 цифр`);
  }
  return ValidateResult.accept(value);
}
```

Использование: `rule.employeeId().allowLowerE()`. Без вызова по-прежнему принимается только заглавная `E`.

Если свой метод меняет `this.config` без `copy()`, две ссылки на одно правило начнут переписывать друг друга. В цепочном методе всегда сначала клонируйте, потом меняйте.

## Текст ошибки из языкового пакета продукта

В `deny` можно импортировать свой пакет текстов проекта:

```typescript
import { i18n } from '@/i18n';

return ValidateResult.deny(i18n.t('errors.badEmployeeId'));
```

`language` фреймворка отвечает за встроенные тексты проверки. Фразы продукта — отдельный набор, см. [интернационализацию бизнеса](/ru/advanced/i18n).

## Как раскладывать файл

Если всё в одном файле, порядок лучше такой: `namespace Options` → класс (объявления цепочек, `validateValue`, `toDocument`, свои цепочки) → `declare module` → `Rule.register`.

Похожие записи можно сверить с:

- [rule.file()](/ru/validators/rules/file) (`@aomex/web`, с `maxSize` и другими)
- `rule.mongoObjectId()` у [Mongoose](/ru/orm/mongoose)
