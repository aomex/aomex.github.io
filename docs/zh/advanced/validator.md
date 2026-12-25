---
outline: deep
---

# 自定义验证器

内置的 `rule.email()`、`rule.uuid()` 覆盖常见形状。工号、带校验位的单号、内部枚举码这类格式，项目里会在 body、query、schema、OpenAPI 里反复出现。每次写 `rule.string().match(/^E\d{6}$/)` 能跑，但报错文案容易各写各的，文档里也只剩普通字符串，改规则时要到处搜。

这一页带你第一次做成 `rule.employeeId()`：校验、类型、文档放在同一处。一次性字段继续用 [验证器列表](/zh/validators/builtins) 加 [通用链式](/zh/validators/chain) 即可。先会挂 `body()`，见 [验证器](/zh/validators/) 和 [请求实体](/zh/web/body)。

做完之后，路由上会写成：

```typescript
mount: [body({ employeeId: rule.employeeId() })];
```

合法工号进 action，非法工号 **422**。字段类型是 `string`。

自定义验证器要同时接上运行时检查、TypeScript 的链式类型，以及 `rule.employeeId()` 这个短名字。缺一块，后面挂 schema 或路由时会卡住。下面按这个顺序做。

## 写出能跑的检查

新建 `src/validators/employee-id.validator.ts`。先只做运行时：值合格就收下，不合格就给出原因。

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
      return ValidateResult.deny(`${label}必须是 E + 6 位数字的工号`);
    }
    return ValidateResult.accept(value);
  }
}
```

`validateValue` 是你要实现的检查函数：

- `value` 是客户端传来的原始值
- `label` 是字段名，适合拼进报错句子
- `ValidateResult.accept(value)` 表示通过，后续使用这里返回的值（你可以在这里做规范化，例如统一成大写 `E`）
- `ValidateResult.deny('...')` 表示失败，字符串会进入错误列表；挂在 Web 路由上时通常变成 **422**

用 [手动校验](/zh/validators/validate) 先单测一把，不必起 HTTP。新建 `src/scripts/check-employee-id.ts`：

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

在项目根目录执行：

```bash
node --import tsx/esm src/scripts/check-employee-id.ts
```

第一行应打印 `E123456`。随后 `'bad'` 会抛错，文案里有你写的那句「必须是 E + 6 位数字的工号」。

`accept` 时返回了和检查不一致的值（例如检查的是字符串，返回了数字），后面的类型和业务会对不上。失败时若 `deny` 传入空字符串，客户端看到的原因会很难读。

## 让链式方法出现在类型里

基类上的 `optional` / `default` / `transform` 等，对你的子类来说需要再声明成对外可用。若不写这些 `declare public`，链式调用后类型容易掉回基类，编辑器补全也会缺。实现已经在基类里，你只要按内置 `rule.string()` 的样子把声明抄上。

打开 `src/validators/employee-id.validator.ts`，改成：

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
      return ValidateResult.deny(`${label}必须是 E + 6 位数字的工号`);
    }
    return ValidateResult.accept(value);
  }
}
```

这些声明分别对应你在业务里会写的链：

| 声明                    | 你之后可以写                                      |
| ----------------------- | ------------------------------------------------- |
| `docs`                  | `rule.employeeId().docs({ description: '工号' })` |
| `optional` / `required` | 字段可缺、或再收回必填                            |
| `nullable`              | 允许 `null`                                       |
| `default`               | 没传时用默认工号                                  |
| `refine`                | 再加一条自定义检查                                |
| `transform`             | 通过后改写成别的形状                              |

`declare protected copy` 让后面的专属链（例如 `allowLowerE()`）克隆时，返回类型仍是 `EmployeeIdValidator`。现在还没有专属链，也先写上。

这时在脚本里应能写 `new EmployeeIdValidator().optional()`，编辑器不再报「没有 optional」。类上漏了 `declare public optional` 等声明时，`.optional()` 之后类型不对、补全也会消失。

## 注册成 rule.employeeId()

业务代码里更希望写 `rule.employeeId()`，而不是每次 `new EmployeeIdValidator()`。需要两处都做：

1. `declare module '@aomex/common'` 增强 `Rule` 接口，编辑器才认 `rule.employeeId()`
2. `Rule.register('employeeId', EmployeeIdValidator)`，运行时才有这个工厂

把下面这段接到同一个文件末尾：

```typescript
import { Rule } from '@aomex/common';

declare module '@aomex/common' {
  export interface Rule {
    employeeId(): EmployeeIdValidator;
  }
}

Rule.register('employeeId', EmployeeIdValidator); // [!code highlight]
```

`Rule.register` 挂上的是无参工厂。需要「另一种模式」时，用链式方法或默认配置，不要指望 `rule.employeeId('v2')`。内置的 `rule.uuid('v4')` 是写在 `Rule` 上的，不是 `register` 出来的。

只写了类、没有 `register`：若你手动增强了模块，类型也许看起来对，运行时会报 `rule.employeeId is not a function`。只 `register`、没有 `declare module`：能跑，但补全没有，字段容易变成宽松类型。

注册要在任何 `rule.employeeId()` 之前执行。习惯做法是在 schema 文件顶部写 `import '@/validators/employee-id.validator'`，或在 `src/web.ts` / `src/cli.ts` 入口统一 import 一次。用到之前没有执行 `Rule.register`，或 schema 没 import 验证器文件，同样会报 `is not a function`。

## 补上 OpenAPI 形状

生成接口文档时，框架会向验证器要一份字段说明。覆盖 `toDocument()`，文档里才会出现 `pattern` 和示例。不写的话，文档里几乎就是普通 `string`。

`OpenAPI` 从 `@aomex/common` 引入。若你项目里的导出路径和跳转不一致，以编辑器跳转为准。

在类里加上：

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

字段上再写 `.docs({ description: '员工工号' })` 时，说明会和这里的形状合在一起。`toDocument()` 只影响文档，不改变运行时谁能通过。

`pattern` 写成和运行时正则不一致，文档允许的值会被接口 422，联调会对不上。没覆盖 `toDocument()`，或生成文档时没扫到用了该规则的路由，文档里仍是普通 string。

## 挂到 schema 和路由

新建 `src/schemas/staff.schema.ts`：

```typescript
// src/schemas/staff.schema.ts
import '@/validators/employee-id.validator';
import { schema, rule } from '@aomex/common';

export const staffSchema = schema({
  employeeId: rule.employeeId(), // [!code highlight]
  name: rule.string().trim().length({ min: 1 }),
});
```

再挂到路由。打开或新建 `src/routers/staff.router.ts`：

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

启动服务（例如 `pnpm start`）后：

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"E123456","name":"Ada"}'
```

成功时状态码 **201**，正文类似 `{ "id": "E123456" }`。

再试非法工号：

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"abc","name":"Ada"}'
```

应得到 **422**，文案来自你在 `deny` 里写的句子。若项目生成了 OpenAPI，该字段应带 `pattern` 和示例。合法工号仍 422 时，先查正则和真实工号是否一致，以及请求体字段名是不是 `employeeId`。

## 再加一条专属链

若还要允许小写 `e`，可以加一条自己的链，写法和内置的 `trim` / `min` 一样：先 `copy()` 出新实例，改配置，再返回。

先在 `Options` 里加字段，再实现方法，并让 `validateValue` 读这个开关：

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
    return ValidateResult.deny(`${label}必须是 E + 6 位数字的工号`);
  }
  return ValidateResult.accept(value);
}
```

用法：`rule.employeeId().allowLowerE()`。不调用时仍只接受大写 `E`。

专属方法里直接改 `this.config` 而不 `copy()`，同一条规则被两处引用时会互相改到。链式方法里始终先克隆再改。

## 报错文案走产品语言包

`deny` 里可以引入项目自己的文案包：

```typescript
import { i18n } from '@/i18n';

return ValidateResult.deny(i18n.t('errors.badEmployeeId'));
```

框架的 `language` 管的是内置校验文案。产品句子是另一套，见 [业务国际化](/zh/advanced/i18n)。

## 文件怎么排

收在一个文件里时，顺序建议是：`namespace Options` → 类（链式声明、`validateValue`、`toDocument`、专属链）→ `declare module` → `Rule.register`。

同类写法还可以对照：

- [rule.file()](/zh/validators/rules/file)（`@aomex/web`，带 `maxSize` 等）
- [Mongoose](/zh/orm/mongoose) 的 `rule.mongoObjectId()`
