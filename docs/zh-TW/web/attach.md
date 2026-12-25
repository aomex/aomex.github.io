---
outline: deep
---

# 檔案上傳

瀏覽器裡選檔案的控制元件、以及很多 App 選圖，提交的是 `multipart/form-data`：同一份表單裡既有普通文本欄位，也有檔案。這就是檔案上傳。

在 aomex 裡，你在路由的 `body()` 中把檔案欄位標成 [`rule.file()`](/zh-TW/validators/rules/file)。校驗通過後，從 `ctx.body` 取出臨時檔案的路徑和摘要，在**這一次請求結束前**搬走（上傳到物件儲存，或複製到本地目錄都可以）。沒掛 `body()` 的 multipart 請求，不會按你的欄位去收檔案。

先會寫 [請求實體](/zh-TW/web/body) 的 `body()`。`rule.file()` 由 `@aomex/web` 提供：路由檔案裡匯入 `body`、`Router` 即可讓型別帶上 `file()`。整站上傳上限在 [Web 應用入口 · body](/zh-TW/web/#body) 的 `formData` 裡，預設單檔案最大 50mb，單次最多 10 個檔案。專屬方法見 [rule.file()](/zh-TW/validators/rules/file)。不必再裝 multer。不要把檔案介面改成收 JSON 裡的 Base64，除非客戶端只能那樣傳。

## 提交 name 和 avatar

新建 `src/routers/avatar.router.ts`：

```typescript
// src/routers/avatar.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/avatar', { // [!code focus:16]
  mount: [
    body({
      name: rule.string(),
      avatar: rule.file(),
    }),
  ],
  action: async (ctx) => {
    const { name, avatar } = ctx.body;
    ctx.send(201, {
      name,
      size: avatar.size,
      hash: avatar.hash,
    });
  },
});
```

客戶端必須用 multipart：`name` 是普通欄位，`avatar` 是檔案。不要手動把 `Content-Type` 設成 `application/json`。

啟動後，準備任意小圖片，例如當前目錄的 `./logo.png`：

```bash
curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada' \
  -F 'avatar=@./logo.png'
```

成功時狀態 **201**，JSON 裡有 `name`、`size`、`hash`。漏傳 `avatar` 會 **422**。

校驗通過後，檔案物件上常用這些欄位：

| 欄位 | 含義 |
| --- | --- |
| `filepath` | 伺服器上的臨時路徑。處理檔案時讀這裡 |
| `size` | 位元組數 |
| `mimetype` | 識別出的型別 |
| `hash` | 檔案摘要 |
| `hashAlgorithm` | 摘要演算法，當前為 `'md5'` |
| `originalFilename` | 客戶端原來的檔名 |

業務裡最常用 `filepath` 和 `hash`。真正上線時，應在 action 裡把檔案上傳到物件儲存或複製走，再返回。

::: warning
返回響應之前若還沒把檔案搬走或上傳完，臨時路徑不保證下一時刻還能讀到。請求結束後臨時檔案會被刪除。
:::

多個檔案若用同一個欄位名提交，寫成 `rule.array(rule.file())`，這時 `ctx.body` 裡對應欄位是檔案物件陣列。見下文。

## 限制體積和圖片型別

`rule.file().maxSize()` / `.mimeTypes()` 在校驗階段就攔住過大或型別不對的檔案，不必進 action 再讀一遍盤。和應用級 `formData` 同時存在時，**取更嚴**的一方。只改了路由、出現 413 時，兩層都要查。

只收不超過 2mb 的檔案：

```typescript
body({
  avatar: rule.file().maxSize('2mb'),
});
```

只收 png，或所有圖片：

```typescript
body({
  avatar: rule.file().mimeTypes('.png', 'image/*'),
});
```

`maxSize` 可以寫位元組數，或 `'2mb'`、`'15KB'` 這類字串。`mimeTypes` 可以寫副檔名（`'.png'`）或 MIME（`'image/jpeg'`、`'image/*'`）。能認出檔案內容型別時，以檔案內容為準，而不是隻信客戶端報的型別。

純文本、CSV、HTML、SVG 等往往沒有穩定的檔案頭。預設情況下，認不出型別就會拒絕。這類檔案需要再呼叫 `fallbackToMimetype()`，改為對照客戶端宣告的 Content-Type：

```typescript
rule.file().mimeTypes('image/svg+xml').fallbackToMimetype(),
```

::: warning
公網頭像不要輕易開 `fallbackToMimetype()`。開啟後更依賴客戶端自己報的型別，只適合內網等你能控制上傳方的場景。
:::

`mimeTypes` 裡寫了無法識別的值時，會在配置階段就報錯，避免誤以為已經限制了型別、實際上卻全部放行。

欄位級 `maxSize` 只收窄這一個欄位。例如欄位允許 2mb、應用級仍是 50mb 時，超過 2mb 會在校驗階段失敗（欄位規則失敗是 **422**）。應用級單檔案上限被突破時，是 **413**。

## 同一欄位一次傳多個附件

HTML 裡多個同名檔案欄位，或一次選擇多個檔案時，用 `rule.array(rule.file())` 收成陣列。用 `.length({ max: n })` 限制這一欄位一次最多幾個，避免塞進過多大檔案。

新建 `src/routers/ticket.router.ts`：

```typescript
// src/routers/ticket.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/tickets', {
  mount: [
    body({
      title: rule.string(),
      attachments: rule.array(rule.file().maxSize('10mb')).length({ max: 5 }), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    ctx.send({
      title: ctx.body.title,
      count: ctx.body.attachments.length,
    });
  },
});
```

```bash
curl -X POST http://localhost:3000/tickets \
  -F 'title=hello' \
  -F 'attachments=@./a.png' \
  -F 'attachments=@./b.png'

curl -i -X POST http://localhost:3000/tickets \
  -F 'title=hello'
```

第一條應看到 `"count": 2`。第二條沒傳 `attachments`，**422**。先在當前目錄準備好 `a.png` 和 `b.png`。同一請求裡所有檔案加起來，還受應用級 `formData.maxFiles` 限制，和路由上的個數一起取更嚴。

## 先改全站 formData 上限

檔案限制分兩層：

| 層 | 你在哪改 | 管什麼 |
| --- | --- | --- |
| `WebApp.body.formData` | `src/web.ts` | 全站預設：單檔案體積、檔案個數、欄位總個數 |
| `body()` + `rule.file()` | 路由 | 這條介面收哪些欄位、這一欄位的型別和體積 |

大檔案站點先調全站上限，再在具體欄位上收緊。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: {
    formData: { // [!code focus:5]
      maxFileSize: '20mb',
      maxFiles: 10,
      maxFields: 100,
    },
  },
  mount: [routers('./src/routers')],
});
```

| 子屬性 | 預設 | 超限時 |
| --- | --- | --- |
| `maxFileSize` | `50mb` | **413** |
| `maxFiles` | `10` | **413** |
| `maxFields` | `100`（文本欄位和檔案欄位合計） | **413** |

上傳的檔案會先落到磁碟臨時目錄，而不是整份讀進記憶體，便於你再流式傳到物件儲存。JSON 請求體的上限是另一項 `payload.maxSize`，和上傳不是同一檔，見 [請求實體](/zh-TW/web/body)。

不要把 `rule.file()` 寫進巢狀物件裡，例如 `{ profile: { avatar: rule.file() } }`。multipart 的欄位名是平鋪的，對不上巢狀名字，檔案收不到。請讓客戶端用平鋪的欄位名，schema 也寫成平鋪。

用 JSON 提交檔案、或 curl 忘了 `-F` 改用 `-d`，都對不上 `rule.file()`，會 422。只改了路由上的 `maxSize('20mb')`、應用級仍更嚴時，以更嚴的為準。action 裡只把 `filepath` 返回給客戶端、自己不搬走：響應結束後文件沒了，客戶端也訪問不到你機器上的臨時路徑。

JSON 和表單欄位怎麼校驗，見 [請求實體](/zh-TW/web/body)。
