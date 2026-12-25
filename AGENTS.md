# AGENTS.md

面向在本仓库改文档的 Agent。本仓是 **aomex 官方文档站**（VitePress），不是框架源码仓。

本文即本仓的文档写作 skill：**写成保姆级教程，把每一位浏览者都当作刚入门的小白。编排学流行框架官方文档，文字不要有 AI 味。**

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

### 先看流行框架怎么编排

写之前先想：Express / Koa / Fastify / Nest / Hono / Vue / Prisma / Zod 的官方文档，这一页会怎么排。学的是**信息怎么往下走**，不是抄英文腔，也不是每页套同一套小标题。

| 页的类型                      | 对照                                                       | 读者打开后应该看到                                        |
| ----------------------------- | ---------------------------------------------------------- | --------------------------------------------------------- |
| 入门 / 安装                   | Vue「快速上手」、Nest「First steps」、Hono Getting Started | 前提一两句 → 命令 → 启动 → 打开哪个地址、看到什么         |
| 功能指南（query、CORS、路由） | Express 路由、Hono 请求与响应、Koa                         | 先说这是什么，立刻给能跑的例子，再解释结果，最后才补变体  |
| 插件 / 中间件                 | Fastify 插件文档                                           | 安装 → 挂到哪 → 最小能跑 → 需要时再改选项                 |
| 验证器专页                    | Zod 的 schema API                                          | 干什么、一段例子、专属方法；不要每页重写一遍完整 Web 应用 |
| 迁移                          | 各框架 migration guide                                     | 对照旧写法，给出 aomex 这边能跑的代码，并写清怎么启动验证 |
| ORM / 第三方                  | Prisma Get started                                         | 第三方产品先给官网链；跟着做完能查到数据                  |

同一栏目里，页与页的**标题和开头不要长得一样**。入门页可以写前提；CORS 页从「浏览器为什么会拦」起笔；`rule.email()` 从邮箱字段起笔。流行文档也是这样：Getting Started 和 Routing 不是同一个骨架。

### 不要 AI 味（很重要）

**保姆级是步骤完整，不是每页填同一张表。** 把自检清单原样写成小标题，读起来就像生成稿。

禁止这些（上一轮常见）：

- 几乎每页都出现「读完你能做出 / 读完这一页 / 读完本页 / 读完并跟着做完」
- 几乎每页都开一个 `## 开始前你需要什么`，下面三条 bullet
- 「这一步在说三件事」「跟着做完，你会得到」「请先确认这三样都有」
- 「新建或打开 xxx。若文件里已有别的路由，只追加……」全站复制
- 每页结尾都是同一套「## 下一步」链接清单
- 合法 / 非法各列三条、每段都 `::: tip` / `::: warning` / `::: details`
- 「不是 X，而是 Y」反复出现；空洞词：强大、优雅、开箱即用、无缝、一站式
- 教练腔：让我们、接下来我们将、恭喜你已经
- 把「这时 `ctx.body.email` 是 string」机械贴在每个 demo 后面
- 版本发布这种组件页也硬套安装教程骨架

要这样写：

- **开头按本页主题起笔**，一两段说清这是什么、读者接下来要敲什么。需要前提时，写进第一段或顺手链到前置页，不要单开一张「开始前」清单（安装页、第一次跑通的入口页除外，那两页本来就该写前提）。
- **步骤仍要写全**：装包、改哪个文件、完整代码、怎么启动、成功看到什么、配错会怎样。这些嵌在叙述里，像坐在旁边带人做，不要做成填空标题。
- **句子长短错开。** 能一句说完就不要拆成三条 bullet。少用排比和「三件事」。
- **用「你」**，平实、具体。像 Vue 中文文档、Express 入门：直接给命令和例子，不煽情、不总结陈词。
- 小标题按**这一页真正要做的事**起，例如「挂上分页参数」「Cookie 登录时写明白名单」。不要每页都是「开始前 / 安装 / 最小示例 / 下一步」。
- 文末链接可有可无；有的话按本页缺口给，不要复制上一页的「下一步」。

反例（AI 味）：每页先「读完你能……」，再「## 开始前你需要什么」，再「## 安装」，再「## 下一步」。
正例：CORS 页先讲浏览器为什么拦，再 `pnpm add`，再改 `src/web.ts`，再用 `curl` 看响应头。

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

下面是**读者必须能从正文里得到的信息**，不是每页必须出现的小标题。缺一项就补进叙述，不要把 1～10 抄成目录。

1. **这是什么**：用白话讲清本页主题是干什么的。第三方产品（ORM、消息队列、文档 UI 等）先用一两句介绍，并给出**官网文档链接**。
2. **做完能看到什么**：例如本机能打开 `/users` 并看到 JSON。写在例子后面，不必单独成段「读完你能」。
3. **前提**：已装 Node、已有项目、前置页。用一句话点明并链过去。只有安装页、第一次起服务的入口页，才适合把前提写成短列表。
4. **装什么**：完整安装命令（含驱动、peer）。写清在项目根目录执行。本页不需要装包就不要硬写安装节。
5. **改哪个文件**：写出路径，如 `src/web.ts`、`src/routers/user.router.ts`。文件不存在就先写「新建这个文件」。
6. **贴完整可粘贴代码**：含必要的 import。不要只给三行片段让他自己拼。
7. **标出这一步的重点**：长 demo 用 focus / highlight；配错对照用 `[!code error]` / `[!code warning]`。
8. **怎么确认成功**：启动命令、要打开的地址、终端或浏览器里大概会看到什么。
9. **配错会怎样**：写在这一步旁边，一两句说清现象（起不来、类型不对、生产会漏数据）。
10. **再往下一块**：一块只推进一件事。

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
3. **怎么写**：至少一段**可粘贴 demo**（长 demo 带 focus / highlight）；对象型选项拆常用字段各给示例或贴着 demo 的小表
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

**不要**文末攒「注意」。易错点、生产 vs 开发写在**正在讲的特性旁边**（demo 后一两句，或下面「提示块」里的容器）。

反例：只列 `min(n)` 签名，或整段代码无焦点。  
正例：分页从 1 起 → 完整可跑片段里用 focus 标出 `.min(1).default(1)`。

### Demo 与代码高亮（必做）

**每个特性都要有可运行/可粘贴的 demo**，不要只靠表格或纯文字。小白要能整段复制，少改就能跑。

**demo 要丰富。** 一个特性不要只给三五行「刚好能过」的片段。按读者会卡住的地方补：

- 最小能跑的一份（含 import、文件路径）
- 成功时长什么样（curl / 打开的地址 / 终端输出 / 响应头，能写就写）
- 配错或校验失败的对照（422、起不来、缺头）
- 常改选项各给一小段可粘贴写法，不要只点名
- 和相邻写法容易混时，给对照（改前 / 改后用 `++` / `--`）

丰富是多场景、能跟着做完，不是把同一段代码复制三遍，也不是每个 demo 都涂同一种高亮。

用 VitePress / Shiki 标记引导视线（本仓 VitePress **1.6.4**）。长 demo 三种处理都要用到：**部分模糊（focus）**、**部分高亮（highlight）**、**什么都不标**。先**深度识别**这一块 demo 在讲什么、噪音在哪、整段要不要读，再决定，禁止全站统一涂一种。配错行、改前改后、互斥写法另用下面的 error / diff / `code-group`，不要拿来代替 focus / highlight。

#### 先识别，再标记

对着**每一个** fence 问完再动手，不要先写标记再找理由：

1. 这一小节的主题是哪一段？还是整段代码都是主题？
2. 有没有 import、样板、第二条路由、logger 初始化这类**可糊的噪音**？
3. 上下文是不是都要读，只需要点一下某一行（某个字段、某个选项）？
4. 实质行是否不超过 4 行？安装命令、curl、响应 JSON、目录树，是不是本来就不该涂？
5. 同一页里，是不是已经连续好几个 fence 都是同一种处理？该换就换。
6. 这一块是配错对照吗？出错的那一行要不要涂 `error` / `warning`？
7. 读者是不是必须在几份写法里选一份（MySQL / Postgres、pnpm / npm）？只有这时才用 `::: code-group`。

| 识别结果                                                                    | 处理                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 长 demo，有样板 / import / 无关第二段，主题是其中一块                       | **部分模糊**：`[!code focus:N]` 圈住主题段，其余变暗       |
| 整段都要读，只想让某一行跳出来                                              | **部分高亮**：`[!code highlight]` 标那一行（最多 1～2 行） |
| 短块（实质行 ≤4）；或整段都是主题、没有可糊的噪音；或命令 / 输出 / 目录本身 | **什么都不标**                                             |
| 对比改前改后                                                                | `[!code ++]` / `[!code --]`，通常不再叠 focus              |
| 配错、会 422 / 起不来 / 生产漏数据的那一行                                  | `[!code error]`；只是不推荐、还能跑则用 `[!code warning]`  |
| 同一件事的几份互斥写法                                                      | `::: code-group`，每块用 `[标签]` 当标签页名字             |

| 标记                                      | 什么时候用                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| `// [!code focus:N]`                      | fence 里有 **import / 样板 / 第二条无关路由**，需要弱化噪音、圈住正在讲的那一段时 |
| `// [!code highlight]`                    | 上下文都要读、只想给关键行加背景；或主题就是某一字段行                            |
| `// [!code focus]`                        | 极少用；几乎总是 `focus:N` 圈一段                                                 |
| `// [!code ++]` / `// [!code --]`         | 对比改前/改后                                                                     |
| `// [!code error]` / `// [!code warning]` | 标出会导致失败或不推荐的那一行；短块也可以标                                      |
| （无标记）                                | 短 demo、纯命令、响应示例、整段都要复制的最小文件                                 |

**4 行以内（含）的 demo 不加任何 highlight / focus**——太短，涂了等于整块亮，没对比。  
反例：整站零 focus（长 demo 视线没落点）；反例：每个 fence 都 highlight 一行（没有对比）；反例：只 focus `ctx.send(users)` 一行、路由定义全糊；反例：安装命令、curl 也涂高亮。

同一页里三种处理应能同时看到。入门长文件用 focus 圈新加的路由；后面讲某一个字段时用 highlight；`pnpm add`、curl、响应 JSON 保持原样。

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

- 先按上面七问识别，再标记。不要先涂再解释。
- **禁止**乱亮 / 乱糊外壳：`router.get('/x', {` 仅当主题就是「注册这条路由」时才作为 focus 起点；讲 query/body 时 focus/highlight 落在 `query({` / 字段上，别只亮 `router.get`。
- 同一 fence 里不要又 focus 整段又 highlight 其中一行——focus 已经把视线圈住了，再亮一行没有对比。讲分页默认值时：若 fence 含 import，用 focus 圈 `query({...})` 那段；若 fence 本身就是这段 query，超过 4 行再 highlight `page` 那一行。
- **4 行以内（含）的 demo 不加** highlight / focus（空行不计入实质行）。
- 一个 fence 里 focus **一段**（或 highlight 1～2 行），不要散点乱标。
- bash / prisma：`# [!code focus:N]` / `# [!code highlight]` / `# [!code error]`。纯 `pnpm add`、单条 curl、单条启动命令不要标。
- 同一 fence 里 focus / highlight 仍按上面规则；`error` / `warning` 只标真正出错的那一行，不要整段涂红。
- **不要**用 `{4}` / `{1,4,6-8}` 按行号高亮——改一行就会错位。一律用行内 `[!code highlight]`。
- 本仓默认关行号。不要给代码块加 `:line-numbers`，正文要指某一行时用 highlight。
- 单独 fence 上写 ` ```ts [src/web.ts] ` **不会**显示成标题（1.6.4 会剥掉）。要粘贴的文件继续在正文写「贴进 `src/...`」，必要时 fence 第一行留 `// src/...`。`[标签]` 只给 `code-group` 当标签页名字。
- 教程页把完整 demo 写在 Markdown 里。不要用 `<<< @/filepath` 引片段，也不要用 `<!--@include: ...-->` 拼页面——读者要能整段复制，各语言稿也要能单独改。
- `::: code-group` 只用于互斥选项。不要把「最小能跑」和「失败对照」塞进同一个 group 让读者来回点。每个标签页里的 fence 仍按上面七问决定标不标。

配错对照（短块也可以标 error，命令和成功响应仍不标）：

```typescript
query({
  page: Number(ctx.request.query.page), // [!code error]
});
```

互斥写法用 code-group，标签写清选的是哪边。外层用四个反引号包住：

````md
::: code-group

```bash [MySQL]
pnpm add @aomex/drizzle drizzle-orm mysql2
```

```bash [PostgreSQL]
pnpm add @aomex/drizzle drizzle-orm postgres
```

:::
````

#### 提示块

本仓没改容器默认标题，会显示英文 **TIP / WARNING / DANGER / INFO / DETAILS**。各语言页都写该语言的自定义标题，标题用这一处真正要提醒的事，不要每页都叫「注意」。

| 写法                          | 什么时候用                                     |
| ----------------------------- | ---------------------------------------------- |
| `::: tip 可以少写一步`        | 可选捷径，不看也能做完本页                     |
| `::: warning 不要手写 Number` | 会 422 对不上、类型没收窄、生产漏配置          |
| `::: danger 密钥会进日志`     | 丢数据、泄密、不可逆                           |
| `::: details 完整的生成结果`  | 很长、本步不必先读完的输出或默认配置；默认合上 |
| `::: info`                    | 少用。能写进段落就不要开盒子                   |

- 易错点优先写在 demo 后面的一两句。容器留给「不看就会配错」的一两处，不要每段一个。
- 全站只用 `:::`，不要用 GitHub 提示 `> [!NOTE]` / `> [!WARNING]`：渲染结果和容器一样，默认标题仍是英文。
- `::: details 标题 {open}` 仅当合上会让人漏掉本步必做的内容。
- `::: raw`、emoji 短代码 `:tada:`、`[[toc]]`、公式（要另装 math 插件）本仓不用。需要链到某一节时，用标题自动生成的锚点即可。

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
- 有没有跳步、半截 demo、或只甩选项表？demo 是否够丰富（最小能跑、成功/失败对照、常改选项）？
- 每个 fence 是否先识别再决定：该模糊的用了 focus，该点一行的用了 highlight，短块和命令保持不标？有失败对照时，出错行有没有 `error` / `warning`？互斥写法该用 `code-group` 的有没有用上？有没有全页同一种涂法，或短块也涂了 focus / highlight？
- 提示块有没有用该语言的自定义标题？有没有和 `> [!WARNING]` 混用？有没有每段都开一个盒子？
- 开头、小标题、结尾是不是又写成了全站同一套模板？有没有「读完你能」「开始前你需要什么」这类套话？
- 读出声来像不像 Vue / Express / Prisma 那种官方文档，还是像填空生成稿？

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
- AsyncAPI：Channel 上 **`payload()` / `emit()`** + **`generateAsyncapi`** 与 Console **`asyncapi()`** 落盘写在同一篇「生成 AsyncAPI」；生成时传 **`channels`**（Channel 目录或实例数组），**不要**传 `app` / `WebsocketApp`。UI 用 `@aomex/asyncapi-ui`。`WebsocketApp` 独立模块导出，HTTP 入口 `attach`；Console 只 import 不 attach。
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
- 插件页写清何时装、生产 vs 开发、挂哪儿；选项表场景化。每一步仍按保姆级教程写，把浏览者当刚入门的小白；编排学流行框架，文字不要有 AI 味。

## 范围边界

| 做                                           | 不做                         |
| -------------------------------------------- | ---------------------------- |
| 改 `docs/**/*.md` 与 VitePress 配置          | 在本仓实现 `@aomex/*` 运行时 |
| 按类型声明 / 脚手架校正示例                  | 编造未发布的 API             |
| 用法与场景文档（保姆级、面向小白、无 AI 味） | 无请求时的提交、发版、改 CI  |
