---
outline: deep
---

# 自定義驗證器

內建的 `rule.email()`、`rule.uuid()` 覆蓋常見形狀。工號、帶校驗位的單號、內部列舉碼這類格式，專案裡會在 body、query、schema、OpenAPI 裡反覆出現。每次寫 `rule.string().match(/^E\d{6}$/)` 能跑，但報錯文案容易各寫各的，文件裡也只剩普通字串，改規則時要到處搜。

這一頁帶你第一次做成 `rule.employeeId()`：校驗、型別、文件放在同一處。一次性欄位繼續用 [驗證器列表](/zh-TW/validators/builtins) 加 [通用鏈式](/zh-TW/validators/chain) 即可。先會掛 `body()`，見 [驗證器](/zh-TW/validators/) 和 [請求實體](/zh-TW/web/body)。

做完之後，路由上會寫成：

```typescript
mount: [body({ employeeId: rule.employeeId() })];
```

合法工號進 action，非法工號 **422**。欄位型別是 `string`。

自定義驗證器要同時接上執行時檢查、TypeScript 的鏈式型別，以及 `rule.employeeId()` 這個短名字。缺一塊，後面掛 schema 或路由時會卡住。下面按這個順序做。

## 寫出能跑的檢查

新建 `src/validators/employee-id.validator.ts`。先只做執行時：值合格就收下，不合格就給出原因。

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
      return ValidateResult.deny(`${label}必須是 E + 6 位數字的工號`);
    }
    return ValidateResult.accept(value);
  }
}
```

`validateValue` 是你要實現的檢查函式：

- `value` 是客戶端傳來的原始值
- `label` 是欄位名，適合拼進報錯句子
- `ValidateResult.accept(value)` 表示通過，後續使用這裡返回的值（你可以在這裡做規範化，例如統一成大寫 `E`）
- `ValidateResult.deny('...')` 表示失敗，字串會進入錯誤列表；掛在 Web 路由上時通常變成 **422**

用 [手動校驗](/zh-TW/validators/validate) 先單測一把，不必起 HTTP。新建 `src/scripts/check-employee-id.ts`：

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

在專案根目錄執行：

```bash
node --import tsx/esm src/scripts/check-employee-id.ts
```

第一行應列印 `E123456`。隨後 `'bad'` 會拋錯，文案裡有你寫的那句「必須是 E + 6 位數字的工號」。

`accept` 時返回了和檢查不一致的值（例如檢查的是字串，返回了數字），後面的型別和業務會對不上。失敗時若 `deny` 傳入空字串，客戶端看到的原因會很難讀。

## 讓鏈式方法出現在型別裡

基類上的 `optional` / `default` / `transform` 等，對你的子類來說需要再宣告成對外可用。若不寫這些 `declare public`，鏈式呼叫後型別容易掉回基類，編輯器補全也會缺。實現已經在基類裡，你只要按內建 `rule.string()` 的樣子把宣告抄上。

開啟 `src/validators/employee-id.validator.ts`，改成：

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
      return ValidateResult.deny(`${label}必須是 E + 6 位數字的工號`);
    }
    return ValidateResult.accept(value);
  }
}
```

這些宣告分別對應你在業務裡會寫的鏈：

| 宣告 | 你之後可以寫 |
| --- | --- |
| `docs` | `rule.employeeId().docs({ description: '工號' })` |
| `optional` / `required` | 欄位可缺、或再收回必填 |
| `nullable` | 允許 `null` |
| `default` | 沒傳時用預設工號 |
| `refine` | 再加一條自定義檢查 |
| `transform` | 通過後改寫成別的形狀 |

`declare protected copy` 讓後面的專屬鏈（例如 `allowLowerE()`）克隆時，返回型別仍是 `EmployeeIdValidator`。現在還沒有專屬鏈，也先寫上。

這時在腳本里應能寫 `new EmployeeIdValidator().optional()`，編輯器不再報「沒有 optional」。類上漏了 `declare public optional` 等宣告時，`.optional()` 之後型別不對、補全也會消失。

## 註冊成 rule.employeeId()

業務程式碼裡更希望寫 `rule.employeeId()`，而不是每次 `new EmployeeIdValidator()`。需要兩處都做：

1. `declare module '@aomex/common'` 增強 `Rule` 介面，編輯器才認 `rule.employeeId()`
2. `Rule.register('employeeId', EmployeeIdValidator)`，執行時才有這個工廠

把下面這段接到同一個檔案末尾：

```typescript
import { Rule } from '@aomex/common';

declare module '@aomex/common' {
  export interface Rule {
    employeeId(): EmployeeIdValidator;
  }
}

Rule.register('employeeId', EmployeeIdValidator); // [!code highlight]
```

`Rule.register` 掛上的是無參工廠。需要「另一種模式」時，用鏈式方法或預設配置，不要指望 `rule.employeeId('v2')`。內建的 `rule.uuid('v4')` 是寫在 `Rule` 上的，不是 `register` 出來的。

只寫了類、沒有 `register`：若你手動增強了模組，型別也許看起來對，執行時會報 `rule.employeeId is not a function`。只 `register`、沒有 `declare module`：能跑，但補全沒有，欄位容易變成寬鬆型別。

註冊要在任何 `rule.employeeId()` 之前執行。習慣做法是在 schema 檔案頂部寫 `import '@/validators/employee-id.validator'`，或在 `src/web.ts` / `src/cli.ts` 入口統一 import 一次。用到之前沒有執行 `Rule.register`，或 schema 沒 import 驗證器檔案，同樣會報 `is not a function`。

## 補上 OpenAPI 形狀

生成介面文件時，框架會向驗證器要一份欄位說明。覆蓋 `toDocument()`，文件裡才會出現 `pattern` 和示例。不寫的話，文件裡幾乎就是普通 `string`。

`OpenAPI` 從 `@aomex/common` 引入。若你專案裡的匯出路徑和跳轉不一致，以編輯器跳轉為準。

在類里加上：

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

欄位上再寫 `.docs({ description: '員工工號' })` 時，說明會和這裡的形狀合在一起。`toDocument()` 隻影響文件，不改變執行時誰能通過。

`pattern` 寫成和執行時正則不一致，文件允許的值會被介面 422，聯調會對不上。沒覆蓋 `toDocument()`，或生成文件時沒掃到用了該規則的路由，文件裡仍是普通 string。

## 掛到 schema 和路由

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

再掛到路由。開啟或新建 `src/routers/staff.router.ts`：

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

啟動服務（例如 `pnpm start`）後：

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"E123456","name":"Ada"}'
```

成功時狀態碼 **201**，正文類似 `{ "id": "E123456" }`。

再試非法工號：

```bash
curl -i -X POST http://localhost:3000/staff \
  -H 'Content-Type: application/json' \
  -d '{"employeeId":"abc","name":"Ada"}'
```

應得到 **422**，文案來自你在 `deny` 裡寫的句子。若專案生成了 OpenAPI，該欄位應帶 `pattern` 和示例。合法工號仍 422 時，先查正則和真實工號是否一致，以及請求體欄位名是不是 `employeeId`。

## 再加一條專屬鏈

若還要允許小寫 `e`，可以加一條自己的鏈，寫法和內建的 `trim` / `min` 一樣：先 `copy()` 出新例項，改配置，再返回。

先在 `Options` 里加欄位，再實現方法，並讓 `validateValue` 讀這個開關：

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
    return ValidateResult.deny(`${label}必須是 E + 6 位數字的工號`);
  }
  return ValidateResult.accept(value);
}
```

用法：`rule.employeeId().allowLowerE()`。不呼叫時仍只接受大寫 `E`。

專屬方法裡直接改 `this.config` 而不 `copy()`，同一條規則被兩處引用時會互相改到。鏈式方法裡始終先克隆再改。

## 報錯文案走產品語言包

`deny` 裡可以引入專案自己的文案包：

```typescript
import { i18n } from '@/i18n';

return ValidateResult.deny(i18n.t('errors.badEmployeeId'));
```

框架的 `language` 管的是內建校驗文案。產品句子是另一套，見 [業務國際化](/zh-TW/advanced/i18n)。

## 檔案怎麼排

收在一個檔案裡時，順序建議是：`namespace Options` → 類（鏈式宣告、`validateValue`、`toDocument`、專屬鏈）→ `declare module` → `Rule.register`。

同類寫法還可以對照：

- [rule.file()](/zh-TW/validators/rules/file)（`@aomex/web`，帶 `maxSize` 等）
- [Mongoose](/zh-TW/orm/mongoose) 的 `rule.mongoObjectId()`
