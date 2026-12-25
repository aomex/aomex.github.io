---
outline: deep
---

# 通用鏈式

在任意 rule.xxx() 上掛**通用鏈**：管「傳沒傳、能不能 null、要不要預設值、嚴不嚴、自定義斷言、轉不轉形、文件怎麼寫」。和 trim、min 這類**專屬**方法正交；專屬見 [驗證器列表](./builtins) 各專頁。

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1),
  q: rule.string().trim().optional(),
});

// GET ?page=2&q=ada  → { page: 2, q: 'Ada' }（若你還鏈了 transform）
// GET 省略 page     → { page: 1, q: undefined }
```

分頁預設值 + 可選搜尋詞，是你在專案裡最常搭的第一種組合。

- optional() 之後，欄位推斷裡常見 T | undefined；default(...) 之後多半是「必有值」，客戶端沒傳也會落到預設。
- nullable() 會單獨允許 null；和「沒傳」不是一回事，PATCH 清空欄位時型別上是 null，不是 undefined。
- strict() 開著時，字串 '18' 往往過不了 `rule.int()`；query 裡幾乎總是字串進來，通常**不對 query 開 strict**。
- refine(fn) 在當前值通過校驗後追加斷言，**不改推斷型別**。寫在 optional() / nullable() 之後時，空值也會進斷言。
- transform(fn) 的返回型別會替換欄位型別——`rule.string().transform(...)` 之後推斷的是 transform 的返回值，不是 string。連續多次 transform 按呼叫順序執行。
- docs(...) **不改執行時型別**，只影響 OpenAPI 後設資料。

個別組合類或 file 可能缺 default / strict，以專頁為準。

下面每個方法都帶「什麼時候用」和可複製 demo；鏈的順序可以先型別約束，再 default / optional，然後 refine / transform，最後 docs。optional / nullable 寫在 refine 前面還是後面，決定空值會不會進這次斷言。

### optional()

欄位可以不傳。undefined 和預設的空串 '' 往往會當成「空」——開了 optional 就通過，值是 undefined。

**什麼時候用：** 列表篩選、PATCH 區域性更新、Console 可選 flag。

```typescript
import { rule } from '@aomex/common';

// GET /users?q=ada —— q 可以完全不出現
rule.string().trim().optional();
```

已 [default(...)](#default值-值) 時一般不必再寫 optional()——有 default 通常就夠。字串若要「空串也算有值」，用 [allowEmptyString()](./rules/string)。

[oneOf](./rules/one-of) / [anyOf](./rules/any-of) / [allOf](./rules/all-of) 開了 optional 時，`''` 和（組合器自身未 nullable 的）`null` 會先交給子規則：子規則接受就保留原值；全部子規則都把該值當成沒填，才收成 undefined。例如 `rule.oneOf([rule.literal(''), rule.int()]).optional()` 傳入 `''` 仍得到 `''`，不會變成 undefined。子規則已經把該值看成有值、但組合本身失敗時（oneOf 命中多條），失敗原樣返回，不會吞成缺省。

### required()

optional() 的反向：再變回必填。

**什麼時候用：** 草稿 schema partial() 之後，正式提交再收緊。

```typescript
import { rule } from '@aomex/common';

const title = rule.string().optional();
title.required();
```

若已有 default(...)，調 required() **通常不會**去掉預設——缺省仍走預設值。

### nullable()

允許 JSON 裡的 null，和「沒傳」分開。

**什麼時候用：** PATCH 裡「傳 null 清空，不傳表示不改」。

```typescript
import { rule } from '@aomex/common';

rule.string().nullable().optional();
// null → 清空；沒傳 → undefined，業務裡跳過該欄位

rule.int().nullable();
```

未開 nullable 時，null 有時會被當成「空」處理，具體以型別提示為準。

PATCH 要清空欄位用 nullable() 傳 null；要表示「不改」靠沒傳 → undefined——別只用 optional() 卻分不清兩者。

### default(值 | () => 值)

沒傳或值為空時直接用預設，欄位變為非必填；預設值本身**一般不再走一遍型別校驗**。

**什麼時候用：** 分頁、排序、新建資源的初始狀態。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1); // [!code highlight]
rule.enum(['asc', 'desc']).default('desc');
rule.date().default(() => {
  return new Date();
});
```

預設可以是函式，校驗時再呼叫——適合「當前時間」、讀配置。日誌裡「客戶端沒傳」會顯示成預設值，排障時要記得。組合器上的 default 同樣先問子規則：子規則接受的 `''` / `null` 會保留，不會被預設值蓋掉。default 補上的值仍會經過後面的 [refine](#refinecheck-message)。

### strict(is?: boolean)

更硬的型別契約：常見效果是少做寬鬆轉換（比如字串悄悄變數字）。

**什麼時候用：** JSON body 契約很硬；**query / 表單**幾乎全是字串，常見做法是不開。

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
// '18' → 失敗

rule.object({ id: rule.int() }).strict();
```

傳 strict(false) 可關掉；不是每個工廠都有這條鏈（例如很多 boolean 場景不靠 strict）。

::: warning
query / 表單幾乎全是字串，在 query 上鍊 strict() 常見後果是整頁 400。
:::

### refine(check, message?)

當前規則（含預設）通過後，再跑一條自定義斷言。返回 `false` 則校驗失敗；**推斷型別不變**。第二參可以是固定字串，或按當前值生成文案的函式；不傳時用「不符合自定義規則」。

**什麼時候用：** 內建連結串列達不了的跨欄位前檢查、業務不變數（例如「結束時間晚於開始」、列舉子集）。許可權、配額仍放 action / 服務層。

```typescript
import { rule } from '@aomex/common';

rule.string().refine((value) => {
  return value.length > 1;
}, '太短'); // [!code highlight]

rule.string().optional().refine((value) => {
  return value === undefined || value.startsWith('id_');
});
```

可以返回 Promise。前面的型別規則失敗時，refine 不會執行。default 補上的值要過 refine。

寫在 `optional()` / `nullable()` **之後**時，空值（undefined / null）會進入斷言；寫在它們**之前**時，後加的空值層會截住空值，這次 refine 看不到。組合器子規則接受或轉換後的值也會進斷言。

```typescript
import { rule } from '@aomex/common';

// optional 在前：沒傳時 refine 看到 undefined
rule.string().optional().refine((value) => {
  return value === undefined || value.length > 0;
});

// refine 在前：沒傳時 optional 截住，refine 不會跑
rule.string().refine((value) => {
  return value.length > 0;
}).optional();
```

### transform(fn)

校驗（含預設、refine）成功後，再把值變成你要的形狀；**推斷型別跟著返回值走**。之後仍可繼續 `refine()` / `transform()`；連續多次轉換按呼叫順序執行，後一次看到前一次的結果。

**什麼時候用：** query 收 CSV、大小寫歸一化、入口處轉成業務列舉。

```typescript
import { rule } from '@aomex/common';

rule.string().transform((s) => {
  return s.split(',').map((x) => {
    return x.trim();
  });
}); // [!code highlight]

rule.string().optional().transform((s) => {
  return s ?? '';
});

rule.string()
  .transform((s) => {
    return s.length;
  })
  .transform((n) => {
    return `n=${n}`;
  });
```

`transform()` 之後型別上只剩 refine / transform / optional / nullable / required / docs；原來的 `length()`、`default()` 不再出現。要對轉換前的值做斷言，把 refine 寫在 transform 前面；要對轉換結果斷言，寫在後面。

可以返回 Promise。別在 transform 裡做許可權、配額等業務判斷——失敗路徑不清晰，留在 action / 服務層。帶 transform 的 schema 做無參 [partial()](./schema#partial) 時可能被限制，可只 partial 指定欄位名。

### docs(schema, mode?)

寫入 OpenAPI 的 description / example 等，**不影響執行時**。

**什麼時候用：** 對接前端、生成文件時要可讀欄位說明。

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ description: '使用者暱稱', example: 'Ada' });
rule.string().docs({ title: 'Name' }, 'replace');
```

docs() 只影響 OpenAPI 後設資料，**不會改變**執行時校驗行為。

| 引數 | 什麼時候用 |
| --- | --- |
| `mode: 'merge'`（預設） | 在已有 docs 上追加 |
| `mode: 'replace'` | 整份覆蓋 |

### Validator.has(source, Type)

靜態方法：探測驗證器或欄位表裡是否**巢狀包含**某驗證器類。

**什麼時候用：** 寫外掛、程式碼生成時偶爾用；業務 action 裡幾乎不需要。

```typescript
import { Validator, rule, StringValidator } from '@aomex/common';

Validator.has(rule.string(), StringValidator);
Validator.has({ nest: { name: rule.string() } }, StringValidator);
```

## 下一步

- [schema](./schema)（partial / pick / extend）
- [驗證器列表](./builtins)（按任務找 rule.xxx()）
- [查詢引數](/zh-TW/web/query) / [請求實體](/zh-TW/web/body)（鏈式規則掛到路由上）