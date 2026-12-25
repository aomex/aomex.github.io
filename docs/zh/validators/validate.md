---
outline: deep
---

# 手动校验

`validate` 拿一份还不可信的数据，对照规则检查，通过后返回收窄后的值。Web 路由上的 `body()` / `query()` 内部也是同一套检查。本页讲你在脚本、单测、自己写的中间件里亲手调用它。

规则可以是单个字段、一张字段表，或 [schema](./schema)。项目需已安装 `@aomex/common`。还没跑过第一次校验的话，先看 [验证器](./)。

## 失败就停

新建 `src/scripts/validate-user.ts`。假设你已有 `src/schemas/user.schema.ts`（没有的话，先按 [schema](./schema) 建好，或把规则直接写成字段表）：

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, userSchema); // [!code highlight]
console.log(user);
```

若暂时还没有 schema 文件，也可以把规则直接写在第二个参数里：

```typescript
import { rule, validate } from '@aomex/common';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, {
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
});

console.log(user);
```

在**项目根目录**执行：

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

通过时，终端打出校验后的对象。`user` 的类型是 `Validator.Infer<typeof userSchema>`（或字段表对应的推断类型），不再是宽的输入类型。

`validate` 返回 Promise，漏写 `await` 会把 Promise 当结果用。

默认行为是失败抛错（`throwOnError: true`）。抛出的错误可以用 `ValidateDeniedError` 接住，并读出全部原因：

```typescript
import { validate, ValidateDeniedError } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try { // [!code focus:10]
  await validate({ name: '', email: 'not-email' }, userSchema);
} catch (error) {
  if (error instanceof ValidateDeniedError) {
    console.error(error.message);
    console.error(error.getValidateErrors());
  } else {
    throw error;
  }
}
```

再跑同一条命令。终端里会看到失败文案；`getValidateErrors()` 给出字符串数组。

路由里 `mount: [body(userSchema)]` 也是「不过关就中断」，只是错误会被收成 HTTP **422**。

`validate` 只管形状。库存、权限、重复注册仍放在 service / action。

## 一次拿回全部错误

管理后台表单常常要把所有红字一起展示。这时传入 `{ throwOnError: false }`。返回值是 `{ data, errors }`：

- 成功：`errors === null`，`data` 是校验后的值
- 失败：`data === null`，`errors` 是 `string[]`

判断失败请看 `errors === null`。不要用 `data === null`：字段开了 `nullable()` 时，合法结果本来就可以是 `null`。

把脚本改成：

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' }; // [!code --]
const input = { name: '', email: 'not-email' }; // [!code ++]

const user = await validate(input, userSchema); // [!code --]
console.log(user); // [!code --]
const result = await validate(input, userSchema, { throwOnError: false }); // [!code ++]

if (result.errors === null) { // [!code ++]
  console.log('通过', result.data); // [!code ++]
} else { // [!code ++]
  console.log('未通过', result.errors); // [!code ++]
} // [!code ++]
```

再执行：

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

名字为空、邮箱格式不对时，你会在 `errors` 里看到不止一条原因（具体条数取决于规则）。把输入改回合法值，应走到「通过」分支。

## 抛错时自己拼文案

默认抛错时，错误消息是第一条原因。若要在抛错前把全部原因收成一句，传入 `errorFormatter`。它只在 `throwOnError` 为 `true`（默认）时生效。

```typescript
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try {
  await validate({ name: '', email: 'not-email' }, userSchema, {
    errorFormatter: (errors) => { // [!code highlight]
      return errors.join('；');
    },
  });
} catch (error) {
  console.error(error);
}
```

这时 `error.message` 会是多条原因用分号连起来的一句话。表单要数组时，仍用上一节的 `throwOnError: false`。

在 `throwOnError: false` 时再写 `errorFormatter`，收集错误的路径不会走这个格式化函数。需要自定义数组内容时，自己处理返回的 `errors`。

## 三种写法怎么选

| 写法 | 什么时候用 |
| --- | --- |
| `await validate(input, schema)` | 脚本、单测、中间件：失败就停 |
| `validate(input, schema, { throwOnError: false })` | 表单要一次展示全部错误 |
| `validate(..., { errorFormatter })` | 仍要抛错，但希望消息里带上全部原因 |

HTTP 入口用 `body` / `query` / `params`。读配置文件、跑定时任务前检查、单测造数据，用 `validate`。规则都放在 `src/schemas/`，同一份 schema 既给路由也给 `validate`，规则只维护一处。

Web API 里到处手写 `validate` 再自己 `throw(422)`，类型和 OpenAPI 容易对不齐。能挂中间件就挂。抛错之后的 JSON 信封见 [错误格式](/zh/web/errors)。字段上的可选、默认值见 [通用链式](./chain)。
