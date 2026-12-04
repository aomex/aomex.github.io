---
outline: deep
---

# rule.hash()

校驗 **十六進位制雜湊串形態**（按演算法定長）：contentMd5、etag、sha256 指紋（不算雜湊，只驗格式）。

通用鏈見 [通用鏈式](../chain)，下文只寫**本規則專屬**方法。

```typescript
import { rule, schema } from '@aomex/common';

export const callbackSchema = schema({
  contentMd5: rule.hash('md5').required(), // [!code highlight]
});
// 'd41d8cd98f00b204e9800998ecf8427e' → 通过
```

- 通過後推斷為 string。
- 演算法只在工廠選：md5 / sha1 / sha256 / sha512 等；帶 0x 或 Base64 通常會失敗。

演算法在工廠引數裡選：`md5`、`sha1`、`sha256`、`sha512` 等。上傳回調、物件儲存 etag 常用 **sha256**（64 位十六進位制）：

```typescript
import { rule, schema } from '@aomex/common';

export const objectSchema = schema({
  etag: rule.hash('sha256').required(),
});
// 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' → 通过
```

未知演算法以型別提示與執行時報錯為準。

通用鏈見 [通用鏈式](../chain)；相近形態見 [string](./string)、[buffer](./buffer)、[file](./file)。
