---
outline: deep
---

# 驗證器列表

`rule.xxx()` 是「某一種欄位該長什麼樣」的工廠。寫 `rule.email()` 表示這個欄位要是郵箱；寫 `rule.int()` 表示要是整數。本頁幫你按手頭的事找到該用哪一個；選定之後點進專頁，看這個工廠自己的方法（例如字串的 `trim`、整數的 `min`）。

幾乎所有工廠都能再掛 [通用鏈式](./chain)，例如 `optional()`、`default()`、`refine()`、`transform()`。專屬方法和通用鏈能不能一起用，以編輯器補全為準。單個 `rule` 從哪引入、第一次怎麼驗，見 [驗證器](./)。

```typescript
import { rule, schema } from '@aomex/common';

export const task = schema({
  email: rule.email(),
  page: rule.int().min(1).default(1),
  avatar: rule.file(),
});
```

上面三個欄位覆蓋大半日常：郵箱標識、分頁整數、上傳檔案。其餘按後面的任務表對號入座。

- `rule.file()` 只在 `@aomex/web` 專案裡註冊。純 Console 入口一般沒有這條。上傳介面見 [檔案上傳](/zh-TW/web/attach)。
- 組合類（`oneOf`、`array`、`tuple`…）通過後，型別是巢狀物件、元組或聯合型別，見各專頁。
- 沒有現成工廠時走 [自定義驗證器](/zh-TW/advanced/validator)。對外 API 不要整份都寫成 `rule.any()`。

分頁常用 `default(1)`；PATCH 常用欄位上的 `optional()`，或 schema 的 [partial](./schema)。

## 先寫一份能跑的欄位表

把常用工廠放進 schema，方便後面路由複用。新建 `src/schemas/signup.schema.ts`：

```typescript
// src/schemas/signup.schema.ts
import { rule, schema, type Validator } from '@aomex/common';

export const signupSchema = schema({ // [!code focus:6]
  email: rule.email(),
  password: rule.string().length({ min: 8, max: 128 }),
  age: rule.int().min(0).max(150).optional(),
  role: rule.enum(['member', 'admin']).default('member'),
});

export type Signup = Validator.Infer<typeof signupSchema>;
```

`Validator.Infer<typeof signupSchema>` 就是校驗通過後的物件型別。`email` 是 `string`，`age` 是 `number | undefined`，`role` 一定有值（沒傳時落到 `'member'`）。

在腳本里驗一把。新建 `src/scripts/check-signup.ts`：

```typescript
import { validate } from '@aomex/common';
import { signupSchema } from '@/schemas/signup.schema';

const data = await validate( // [!code highlight]
  {
    email: 'ada@example.com',
    password: 'correct-horse',
  },
  signupSchema,
);

console.log(data);
```

在專案根目錄執行：

```bash
node --import tsx/esm src/scripts/check-signup.ts
```

成功時終端裡能看到 `role: 'member'`，因為你沒傳 `role`，預設值補上了。指令碼完整寫法見 [手動校驗](./validate)。

郵箱寫成 `rule.string().match(...)` 也能攔一部分，但專用的 `rule.email()` 報錯和 OpenAPI 更準。對外資源 id 該用 `rule.uuid()` 時，不要只寫裸的 `rule.string()`。

## 按任務找工廠

| 你要做… | 先去 |
| --- | --- |
| 使用者名稱、備註、搜尋詞 | [`rule.string()`](./rules/string) |
| 分頁、數量、自增 id | [`rule.int()`](./rules/int) |
| 金額、比率（小數） | [`rule.decimal()`](./rules/decimal) 或 [`rule.number()`](./rules/number) |
| 開關、是否同意協議 | [`rule.boolean()`](./rules/boolean) |
| 註冊郵箱、登入賬號 | [`rule.email()`](./rules/email) |
| 回撥 URL、跳轉連結 | [`rule.url()`](./rules/url) |
| 資源 id（UUID / ULID） | [`rule.uuid()`](./rules/uuid) · [`rule.ulid()`](./rules/ulid) |
| 生效時間、預約時段 | [`rule.date()`](./rules/date) |
| 固定列舉（角色、狀態） | [`rule.enum()`](./rules/enum) · [`rule.literal()`](./rules/literal) |
| JSON body 巢狀物件 | [`rule.object()`](./rules/object) 或欄位表字面量 |
| 標籤列表、批次 id | [`rule.array()`](./rules/array) |
| 按位置異構陣列（起止對、argv） | [`rule.tuple()`](./rules/tuple) |
| 動態鍵配置袋 | [`rule.record()`](./rules/record) |
| 支付方式 / Webhook 多形態 | [`rule.oneOf()`](./rules/one-of) · [`rule.anyOf()`](./rules/any-of) |
| 頭像、附件 multipart | [`rule.file()`](./rules/file) + [檔案上傳](/zh-TW/web/attach) |
| 大整數、雜湊串、IP | [`rule.bigint()`](./rules/bigint) · [`rule.hash()`](./rules/hash) · [`rule.ip()`](./rules/ip) |
| Buffer / Uint8Array / 流式欄位 | [`rule.buffer()`](./rules/buffer) · [`rule.uint8array()`](./rules/uint8array) · [`rule.stream()`](./rules/stream) |
| 實在不想約束（過渡） | [`rule.any()`](./rules/any) |

金額、餘額對精度敏感時用 `rule.decimal()`。普通計數、分頁用 `rule.int()` 即可。

## 幾個容易選錯的例子

整數分頁。query 裡傳來的常常是字串 `'2'`，預設會收成數字：

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1);
```

開關。表單裡常見 `'true'` / `'1'`，`rule.boolean()` 預設會收成真假值：

```typescript
import { rule } from '@aomex/common';

rule.boolean().default(false);
```

巢狀資料。欄位表裡可以直接寫裸物件，效果等同再包一層 `rule.object(...)`：

```typescript
import { rule, schema } from '@aomex/common';

export const profileSchema = schema({
  name: rule.string().trim().length({ min: 1 }),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
    city: rule.string().optional(),
  },
});
```

標籤列表：

```typescript
import { rule } from '@aomex/common';

rule.array(rule.string().trim());
```

二選一（例如 id 可以是數字或 UUID 字串），見 [oneOf](./rules/one-of)：

```typescript
import { rule } from '@aomex/common';

rule.oneOf([rule.int(), rule.uuid()]);
```

一個接口裡全是 `rule.any()` 只適合臨時聯調。通過後型別幾乎幫不上忙，OpenAPI 也寫不清契約。

## 工廠分組（備查）

**文本與數字：** [string](./rules/string) · [number](./rules/number) · [int](./rules/int) · [bigint](./rules/bigint) · [decimal](./rules/decimal) · [boolean](./rules/boolean)

**時間與標識：** [date](./rules/date) · [email](./rules/email) · [url](./rules/url) · [uuid](./rules/uuid) · [ulid](./rules/ulid) · [ip](./rules/ip) · [hash](./rules/hash)

**列舉與字面量：** [enum](./rules/enum) · [literal](./rules/literal)

**結構：** [object](./rules/object) · [record](./rules/record) · [array](./rules/array) · [tuple](./rules/tuple) · [buffer](./rules/buffer) · [uint8array](./rules/uint8array) · [stream](./rules/stream)

**組合：** [oneOf](./rules/one-of) · [anyOf](./rules/any-of) · [allOf](./rules/all-of) · [any](./rules/any)

**Web：** [file](./rules/file)
