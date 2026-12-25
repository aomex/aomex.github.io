---
outline: deep
---

# rule.hash()

上传回调里的 `contentMd5`、对象存储 etag、文件 sha256 指纹，长得像一段十六进制摘要。`rule.hash(算法)` **不会**替你计算哈希，只看这串字符：长度是否符合该算法，并且只允许 `0-9`、`a-f`（大小写均可）。过关后类型是 `string`。

长度不对、带 `0x`、或含 `g` 这类非十六进制字符时，挂到 [请求实体](/zh/web/body) 后通常 **422**。本规则没有专属链式方法；算法只在工厂参数里选。可选 / 默认值见 [通用链式](../chain)。

「任意 hex、不限算法长度」用 [string](./string) 加 `match`；要转成字节用 [buffer](./buffer) 或 [uint8array](./uint8array)。客户端传来的是 Base64 时，本规则不会自动解码。

把这段贴进 `src/schemas/callback.schema.ts`：

```typescript
import { rule, schema } from '@aomex/common';

export const callbackBody = schema({
  contentMd5: rule.hash('md5'),
});
```

- `'d41d8cd98f00b204e9800998ecf8427e'`（32 位 hex）→ 通过
- 少一位、多一位、或含 `g` → 422

## 工厂参数：算法

算法写在 `rule.hash(...)` 的括号里。写错名字时以类型提示为准。

| 算法 | 十六进制长度 | 常见场景 |
| --- | --- | --- |
| `md5` / `md4` | 32 | 旧系统校验和 |
| `sha1` | 40 | Git、旧 etag |
| `sha256` | 64 | 文件指纹、对象存储 |
| `sha384` | 96 | 更长的 SHA-2 |
| `sha512` | 128 | 更长的 SHA-2 |
| `ripemd128` / `tiger128` | 32 | 少见算法对接 |
| `ripemd160` / `tiger160` | 40 | 少见算法对接 |
| `tiger192` | 48 | 少见算法对接 |
| `crc32` / `crc32b` | 8 | 短校验 |

对象存储 etag 常用 sha256：

```typescript
import { rule, schema } from '@aomex/common';

export const objectBody = schema({
  etag: rule.hash('sha256'),
});
```

64 位 hex 通过；改成 md5 那种 32 位长度会 422。
