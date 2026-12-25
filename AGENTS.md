# AGENTS.md

面向在本仓库改文档的 Agent。本仓是 **aomex 官方文档站**（VitePress），不是框架源码仓。

本文即本仓的文档写作 skill：**写成保姆级教程，把每一位浏览者都当作刚入门的小白。**

## 项目速览

- 文档根目录：`docs/`
- 站点配置：`docs/.vitepress/config.mts`（`nav` / `sidebar`）
- 本地：`pnpm dev`；构建：`pnpm build`
- 框架实现参考（只读，勿在本仓「发明」API）：
  - 源码：`../aomex`（同级仓库时）
  - 脚手架约定：`../create-aomex`（目录、Prisma Json、生成路径等）

## 回复与文案语言

- 对用户说明、提交说明：**简体中文**（除非用户明确要求其他语言）。
- 文档正文按 locale（均带路径前缀）：`docs/zh/` 简体、`docs/zh-TW/` 台湾繁体、`docs/en/` 英文，以及 `docs/ja|ru/`；侧栏文案与链接前缀在 `docs/.vitepress/config.mts` 的 `locales` 里维护。
- 根路径 `/` **没有正文**，只做语言识别后跳转：`zh-TW` / `zh-Hant`→`/zh-TW/`；其它 `zh*`→`/zh/`；`ja*` / `ru*`→对应前缀；`en*` 或无法识别（含 `ko*`）→`/en/`。顶栏切换写入 `localStorage`（`aomex-docs-locale`）。深链不自动改语言。实现见 `docs/.vitepress/theme/`。
- 代码标识、包名、API 名保持原样（写法与源码一致）。
- 简体在 `docs/zh/`；改完后同步繁体可用 OpenCC（`cn → twp`）写入 `docs/zh-TW/`，绝对链接用 `/zh-TW` 前缀；勿改代码 fence 内标识符。
- 日语 / 俄语：用 `pnpm translate ja|ru`（源为 `docs/zh/`，需 `TRANSLATE_API_KEY` 或 `OPENAI_API_KEY`）。脚本跳过代码 fence、加 locale 前缀，并生成 `scripts/generated/{id}-labels.json`；**默认不自动改 config**。未启用前不要提交未审的 `docs/ja|ru`。

### 正文里的行内代码

短词当普通词写；**稍长的代码片段必须用反引号**，否则正文里一串符号难扫。

| 加反引号（长一点的片段）                                                                                | 可裸写（短词 / 概念）                                                        |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `` `routers('./src/routers')` ``、`` `Router({ mount: [...] })` ``、`` `new WebApp({ ... })` ``         | mount、action、Router、query、body（当普通名词）                             |
| `` `Number(ctx.request.query.page)` ``、`` `rule.int().min(1).default(1)` ``、`` `ctx.request.query` `` | get / post、page、number（上下文已清楚时）                                   |
| 路径 `` `src/schemas/*.schema.ts` ``、包名 `` `@aomex/web` ``、字面量 `` `zh-CN` ``                     | 「方法级 mount」「挂上 query()」里的短调用可裸写或只给带参数的长调用加反引号 |

反例（斑驳）：一句里给 mount、action、query()、ctx 各包一层。  
反例（该亮不亮）：「用 routers('./src/routers') 一次性挂上」——整段调用应写成 `` `routers('./src/routers')` ``。

同一段里同一长片段出现多次：第一次加反引号即可，后文可简写。表格单元格照常可用反引号。

**正文里的 `<…>` 必须包进反引号**（如 `` `get<T>(key)` ``、`` `Promise<Document>` ``、`` `Record<string, V>` ``、`` `Bearer <token>` ``）。VitePress 按 Vue 编译 Markdown，裸露的 `<T>` 会被当成 HTML 标签，后面整段文字会吞进「未闭合元素」里，看起来像 demo 没结束。代码 fence 内部不受影响。

## 文档写法（最重要）

### 读者设定：刚入门的小白

**每一位打开文档的人，都按刚入门的小白来写。**

默认他：

- 没读过相邻页，也不记得上一页讲过什么
- 不知道 aomex 术语（mount、schema、envelope、Channel…）
- 不知道第三方库是干什么的（Drizzle、Prisma、Mongoose、Kafka、CORS…）
- 不知道文件该建在哪、命令该在哪个目录敲、成功时长什么样
- 不会根据半截示例自己补全 import、路径、启动命令

文档必须是**保姆级教程**：一步一步带他做完。禁止按「扫一眼选项表就能上手」的熟手来写。

即使本页标题带「高级」，读者也是**第一次做这件事的人**。高级只表示主题更深，不表示可以省略步骤、术语解释和完整 demo。

### 对读者怎么说话

- **用「你」**：「你可以…」「你会看到…」「把这段贴进 `src/web.ts`」。
- **不要用「我」**：「我一般…」「我优先…」「我会改成…」。
- 平实、具体。不要培训班腔：少用「今天要完成什么」「学员」「踩坑课」「别这样」这类课堂标题。
- 不要作者笔记、原理课、API 辞典口吻。读者要的是：这是什么 → 现在做什么 → 敲什么 → 做成了会看到什么。

### 保姆级：每一步都带着手做

写任何一页，按这个顺序推进，缺一步就补上：

1. **这是什么**：用白话讲清本页主题是干什么的。第三方产品（ORM、消息队列、文档 UI 等）先用一两句介绍，并给出**官网文档链接**。
2. **读完能得到什么**：例如「本机能打开 `/users` 并看到 JSON」。
3. **开始前你需要什么**：已装 Node、已有项目、前置页。用一句话点明并链过去，不要默默假设他做过。
4. **装什么**：完整安装命令（含驱动、peer）。写清在项目根目录执行。
5. **改哪个文件**：写出路径，如 `src/web.ts`、`src/routers/user.router.ts`。文件不存在就先写「新建这个文件」。
6. **贴完整可粘贴代码**：含必要的 import。不要只给三行片段让他自己拼。
7. **标出这一步的重点**：长 demo 用 focus / highlight。
8. **怎么确认成功**：启动命令、要打开的地址、终端或浏览器里大概会看到什么。
9. **配错会怎样**：写在这一步旁边，一两句说清现象（起不来、类型不对、生产会漏数据）。
10. **再进入下一步**：一块只推进一件事。

**不要跳步。** 装依赖、建文件、挂到哪里、怎么跑通、怎么验证，少写一步小白就会卡住。

### 术语与概念

- **第一次出现的术语先解释，再使用。** 例如先说「mount 就是把中间件或路由挂到应用上」，后面才写 `mount: [...]`。
- **每个概念 / 选项先说是干什么的**，再说什么时候用，再贴配置。不要一上来只甩 `shutdown: { timeout }`。
- 假定读者**看得见 TypeScript 类型提示**，但对 aomex 与本页主题是陌生人。不讲源码，不编实现细节。
- 拿不准的机制：写「按类型提示来」或链到专页。核对 API 时读同级 `../aomex` 的类型声明；**正文仍按黑盒用法来写**。

| 少写                                | 多写                                       |
| ----------------------------------- | ------------------------------------------ |
| 类继承、内部钩子、实现原理          | 这一步解决什么、你现在敲什么               |
| 按 API 清单扫字段、一步塞完所有选项 | 先最小能跑，再补常改选项                   |
| 「该选项在底层表示…」               | 「什么时候用；配错会上线出什么问题」       |
| 「显然」「只需」「众所周知」        | 把默认当小白不知道，把步骤写全             |
| 只点参数名 / 默认值一带而过         | 每个公开选项讲清怎么用 + 可粘贴 demo       |
| 半截代码、省略 import / 路径        | 完整文件路径 + 可粘贴片段 + 如何确认做成了 |

### 参数与选项：事无巨细，都要教会怎么用

公开配置项、构造参数、方法选项（含布尔开关、时长、对象细调、回调）**一律当教程写**，不要只在段落里点名或丢进「见类型」：

1. **是干什么的**（解决什么问题）
2. **什么时候用 / 默认是什么 / 不配会怎样**
3. **怎么写**：至少一段**可粘贴 demo**（优先带 focus / highlight）；对象型选项拆常用字段各给示例或贴着 demo 的小表
4. **配错 / 易错**写在旁边一两句（生产 vs 开发、和相邻选项的互斥等）

| 禁止                                     | 要求                                                       |
| ---------------------------------------- | ---------------------------------------------------------- |
| 「还支持 `foo` / `bar`」一笔带过、无示例 | 每个公开选项（或一组紧密相关的开关）都有「怎么配」的代码   |
| 只写默认值数字，不说单位与场景           | 写清单位（毫秒 / `10s`）、典型取值、何时改大改小           |
| 对象选项只列字段名                       | `true` 最简开法 + 对象细调各一份 demo（或同 fence 里分步） |
| 新增 API 只改一句话 changelog 腔         | 对照源码类型把该页相关选项补全，缺 demo 就补               |

可先给**最小能跑**，再在紧随其后的小节补常改选项——但「常改 / 进阶」仍要有用法与 demo，**不能**永久停在点名。内部实现细节、未导出符号不必写。

### 叙事方式：边讲边敲，一步一步，不要章章同构

写文档像**坐在小白旁边，对着屏幕把活做完**：先说这一步要干什么 → 指出改哪个文件 → 贴一段能跑的代码（focus 标出重点）→ 告诉他做成了会看到什么 → 顺口交代类型 / 易错 / 选项 → **再**往下一块。一块只推进一件事，别在同一段里同时讲挂载、鉴权、限流。

**禁止**每页都固定三板斧：`## 示例` → `## 类型` → `## 常用选项`（再加 `## 相关`）。这样读起来像填表，不像在带人上手。

可以这样组织（按内容需要取舍，标题随便起、也可以没有小标题）：

- 开头：这是什么、读完你能做出什么；第三方产品附官网文档
- 一块完整 demo，讲挂载 / 字段时 highlight 关键行；类型用「这时 `ctx.query.page` 已是 number」这类**夹在段落里的一句**，不必单开「类型」章
- 下一个特性再开一小节 + 新 demo；选项在用到时说「什么时候用」，并给出怎么配的代码，不要先甩一张总表再补代码、也不要只点名不示范
- 真需要对照表时（出口列表、适配器选型、选项一览）可以有表，但**表要贴着对应 demo**，不是每页必有的「常用选项」、更不是没有示例的字段清单

配置 / 参数 / 方法：做什么 → 什么时候用 → **带 focus 的 Demo** → 顺带类型或易错（同一段里说完）。

### 注意事项写在哪

**不要**文末攒「注意」。易错点、生产 vs 开发写在**正在讲的特性旁边**（demo 后一两句，或 `::: tip` / `::: warning`）。

反例：只列 `min(n)` 签名，或整段代码无焦点。  
正例：分页从 1 起 → 完整可跑片段里用 focus 标出 `.min(1).default(1)`。

### Demo 与代码高亮（必做）

**每个特性都要有可运行/可粘贴的 demo**，不要只靠表格或纯文字。小白要能整段复制，少改就能跑。

用 VitePress / Shiki 标记引导视线。两种都要会用，**别因怕滥用就把 focus 全删光**。

| 标记                              | 什么时候用                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| `// [!code focus:N]`              | fence 里有 **import / 样板 / 第二条无关路由**，需要弱化噪音、圈住正在讲的那一段时——**优先用** |
| `// [!code highlight]`            | 上下文都要读、只想给关键行加背景；或主题就是某一字段行                                        |
| `// [!code focus]`                | 极少用；几乎总是 `focus:N` 圈一段                                                             |
| `// [!code ++]` / `// [!code --]` | 对比改前/改后                                                                                 |

**有样板的长 demo → focus 圈主题段；较长块里的单点字段 → highlight。**  
**4 行以内（含）的 demo 不加任何 highlight / focus**——太短，涂了等于整块亮，没对比。  
反例：整站零 focus（长 demo 视线没落点）；反例：只 focus `ctx.send(users)` 一行、路由定义全糊。

```typescript
// ✅ 讲「怎么注册路由」：focus 整条 router.get（含 action）；import / 数据 / 第二条路由变暗
router.get('/users', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send(users);
  },
});

// ❌ 只亮 send —— 读者看不清在注册什么
ctx.send(users); // [!code focus]

// ❌ ≤4 行的短块还加 highlight / focus —— 没对比，直接裸写
mount: [routers('./src/routers')], // [!code highlight]
```

**highlight 标「正在讲的那一行」，不是无关外壳；且整段须超过 4 行。**

```typescript
// ✅ 本段在讲分页默认值，且整段够长 → highlight 那一行
page: rule.int().min(1).default(1), // [!code highlight]

// ✅ 本段在讲 envelope，fence 含 import + formatError 样板 → focus 圈 envelope 段
envelope: { // [!code focus:7]
  content: {
    success: envelope.success,
    statusCode: envelope.statusCode,
    data: envelope.payload,
  },
},
```

规则：

- 先问：本小节主题是哪**一段**？有噪音可糊 → `focus:N`；只要点一下某字段 → `highlight`。
- **禁止**乱亮 / 乱糊外壳：`router.get('/x', {` 仅当主题就是「注册这条路由」时才作为 focus 起点；讲 query/body 时 focus/highlight 落在 `query({` / 字段上，别只亮 `router.get`。
- **4 行以内（含）的 demo 不加** highlight / focus（空行不计入实质行）。
- 一个 fence 里 focus **一段**（或 highlight 1～2 行），不要散点乱标。
- bash / prisma：`# [!code focus:N]` / `# [!code highlight]`。

### 示例代码风格

文档里的函数（含箭头函数、回调）**一律写花括号，并显式 `return`**，不要用表达式体省略。

```typescript
// ❌
input: (s) => s.extend({ profile: userProfile.optional() }),

// ✅
input: (s) => {
  return s.extend({ profile: userProfile.optional() });
},
```

例外：`combineServices` 的懒加载工厂跟脚手架一致，写成 `() => import('./xxx.service.js')`，不要花括号 + `return`。

### 写完自检（每页都过一遍）

- 开头有没有用白话讲清「这是什么」？第三方产品有没有官网文档链接？
- 没读过别的页的人，能不能按本页从安装走到验证成功？
- 每个新术语第一次出现时，有没有先解释？
- 每段代码有没有写清贴到哪个文件？缺的 import 有没有补上？
- 有没有告诉读者做成了会看到什么、配错会怎样？
- 有没有跳步、半截 demo、或只甩选项表？

有一项答不上来，就继续补，不要收工。

## 内容禁忌

- **不要**写「旧文档已合并」「从某某页搬迁」之类迁移备注。
- **不要**虚构不存在的 API / 选项；以类型声明与脚手架用法为准。
- **不要**在用户未要求时 `git commit` / `push`。
- 改文档时保持既有结构与交叉链接；非必要不改 `config.mts` 以外的工程配置。

## 信息架构约定

侧栏大致顺序（以 `config.mts` 为准）：

开始 → Web → Console → **WebSocket** → 通用模块 → **ORM** → **验证器** → **迁移指南**（默认合上）→ 高级

- 顶栏只留 Web / Console。
- **ORM**是一级栏目（默认展开），放在 **通用模块之后、验证器之前**：Drizzle / Prisma / Mongoose。正文文件在 `docs/{locale}/orm/`，站点路径 `/orm/drizzle` · `/orm/prisma` · `/orm/mongoose`。
- 验证器是一级栏目，放在 **ORM 之后**；「验证器列表」默认 `collapsed: true`。
- Web 下含：输入输出（含 SSE；默认合上）、常用中间件、**Web 安全**（默认合上：abuse / attempt-limit / quota / rate-limit / csrf / otp-challenge / helmet）、身份认证、**业务文档**（默认合上）。
- **业务文档**挂在 **Web 应用** 下（路径前缀 `/openapi/`）：侧栏先挂 **Swagger UI / Redoc UI / Scalar UI**，再是 **怎么选文档 UI**（`/openapi/choose-ui`，三套对照），然后是 **生成OpenAPI**（含 `generateOpenapi` 与 Console `openapi()` 落盘，同页 `/openapi/`）、Tags、Markdown 文案。各 locale 侧栏均挂 Tags 与 Markdown（`includeOpenapiExtras: true`）。
- OpenAPI：生成包为 **`@aomex/openapi-generator`**。**路由声明 + `generateOpenapi`** 与 **`openapi()` + Console 落盘**写在同一篇「生成OpenAPI」；落盘指令仍挂在 `ConsoleApp` 上。生成时传 **`app`（`WebApp` 实例）**，由其带出全局 mount 与 envelope；**不要**再手写一份 `mount` 数组。CLI 入口为 **`@aomex/console/bin`**（包不再提供全局 `aomex` bin；项目 `package.json` 脚本常写成 `"aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"`）。CLI import 时用 `import.meta.main` 包住 `app.listen()`，避免副作用起服。Cron 子任务先继承调度进程 `execArgv`，不自动补 `--config-file`；子进程堆 / 线程池用 `crons()` / `cron()` 的 `child`（按字段覆盖）。
- **WebSocket 应用**（路径前缀 `/websocket/`；一级栏目默认合上）：应用入口 → 事件路由 Channel → 输入输出（`payload` / `emit`；默认合上）→ 传输层 → 多机 Hub → 常用中间件（`/websocket/access-log` · `/websocket/rate-limit` · `/websocket/abuse`，**只写 socket 用法**）→ **业务文档**（默认合上：AsyncAPI UI + 生成 AsyncAPI，路径前缀 `/asyncapi/`）。
- Web 常用中间件里的访问日志 / 请求限速 / 滥用防护（`/web/middleware/access-log` · `/web/security/rate-limit` · `/web/security/abuse`）**只写 HTTP 用法**；与 WebSocket 页互不重复，需要对照时各页文末可单链，不把两套写法写进同一篇。
- AsyncAPI：Channel 上 **`payload()` / `emit()`** + **`generateAsyncapi`** 与 Console **`asyncapi()`** 落盘写在同一篇「生成 AsyncAPI」；UI 用 `@aomex/asyncapi-ui`。`WebsocketApp` 独立模块导出，HTTP 入口 `attach`；Console 只 import 不 attach。
- **中间件 / 服务层 / 缓存 / 日志 / Kafka / 链路追踪** 放在 **通用模块**（不再单开「核心概念」）。链路追踪正文在 `docs/{locale}/core/async-trace.md`，路径 `/core/async-trace`。**Drizzle / Prisma / Mongoose** 放在 **ORM** 专栏，文件在 `docs/{locale}/orm/`。
- **Cron** 挂在 **Console** 侧栏，正文在 `docs/{locale}/console/cron.md`，路径 `/console/cron`。
- **Web 常用中间件** 正文在 `docs/{locale}/web/middleware/`，路径 `/web/middleware/...`。
- **Web 安全** 正文在 `docs/{locale}/web/security/`，路径 `/web/security/...`。
- **身份认证** 正文在 `docs/{locale}/web/auth/`，统一入口是 `index.md`，路径 `/web/auth/`。
- OpenAPI / AsyncAPI 正文分别在 `openapi/`、`asyncapi/`。
- 旧路径 `/plugins/...` 由主题在浏览器里跳到新路径；改链接时用新路径。

## 验证器与 schema

- 可复用字段表约定：`src/schemas/xxx.schema.ts`。
- 通用链集中在 `docs/validators/chain.md`；各 `rules/*` 只写专属方法。
- 专用形态（email / url / uuid…）优先专用工厂。
- 自定义验证器放高级指南；**手动校验**（`validate()`）放验证器栏目。
- **高级指南**仍按小白来写：第一次做自定义的人，一步一步做完——先说会遇到什么、为什么要自定义，再拆步骤（建文件 → 写最小可跑 → 补类型 / 文档钩子 → 挂到路由试一下 → 配错会怎样）。禁止只甩一个大 demo 或一张表就收工；也禁止培训班腔。仍用「你」，不用「我」。

## Prisma 文档要点

Json 对齐全链路：`generator aomex` + `prisma-json-types-generator` + `/// [Name]` → 生成物直接导出 `prismaInput` / `prismaOutput` / `prismaEnum`（模型为 getter 懒加载，按名访问，不要 spread）→ 业务侧按需 `omit` / `extend` → `PrismaJson` 用 `Validator.Infer`。无覆盖时可直接引用生成文件；有 Json / 敏感字段时在业务侧派生后再给路由用。事务上下文：组合根用 `withPrismaTransactionContext` 包装客户端后，`$transaction` 内再访问原客户端会自动进当前事务，不必把 `tx` 层层下传。唯一键冲突：路由挂 `prismaUniqueConstraint()` 把冒出的 `P2002` 换成 409 固定文案；业务侧手动判断用 `isDuplicateKey`（改写后用 `instanceof PrismaUniqueConstraintError`）。生成物里可空只看 `?`，`@default` 不取消 nullable。

## Drizzle 文档要点

`drizzleInput(table)` / `drizzleOutput(table | view)` 按模型生成校验；Json 用 `withValidator` 钉形状（先配好列再包）。事务上下文：组合根用 `withDrizzleTransactionContext` 包装后，`transaction` 回调内再访问原客户端会自动进当前事务。唯一键冲突：路由挂 `drizzleUniqueConstraint()` 换成 409；业务侧 `isDuplicateKey`（改写后用 `instanceof DrizzleUniqueConstraintError`）。`drizzle-orm` peer 为 `>=0.45.0 <1`。

## 改文档时的操作习惯

- 增删侧栏条目：同步改 `docs/.vitepress/config.mts`。
- 新页面补交叉链接，避免孤儿页。
- 插件页写清何时装、生产 vs 开发、挂哪儿；选项表场景化。每一步仍按保姆级教程写，把浏览者当刚入门的小白。

## 范围边界

| 做                                  | 不做                         |
| ----------------------------------- | ---------------------------- |
| 改 `docs/**/*.md` 与 VitePress 配置 | 在本仓实现 `@aomex/*` 运行时 |
| 按类型声明 / 脚手架校正示例         | 编造未发布的 API             |
| 用法与场景文档（保姆级、面向小白）  | 无请求时的提交、发版、改 CI  |
