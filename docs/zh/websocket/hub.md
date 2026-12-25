---
outline: deep
---

# 多机 Hub

Hub 记的是谁在哪个房间，以及广播时怎么送到这些人。默认的内存 Hub 只认识**当前这个 Node 进程**里的连接。本地只开一份服务时，这样完全够用。

下面两种情况必须换 Redis Hub：

- 线上跑了多个 Web 副本，用户可能连到不同机器
- Console 或其它进程也要 `ws.room(...).send`，推给 Web 进程上还连着的浏览器

[Redis](https://redis.io/docs/latest/) 是常用的内存数据库。这里用到的是它的 [发布 / 订阅](https://redis.io/docs/latest/develop/pubsub/)：一台机器把「请推这个房间」发出去，其它机器收到后再推给自己这边的连接。aomex 的 Redis Hub 用 [ioredis](https://github.com/redis/ioredis) 连 Redis。

传输层（标准 WebSocket 或 Socket.IO）和 Hub 分开配。换客户端协议不必换 Hub。上多机只换 Hub。

单机先按 [应用入口](/zh/websocket/) 把 WebSocket 跑通。跨进程推送时，本机或服务器上要有一份可访问的 Redis。还没装的话，可用 Docker 先起一个（需已安装 [Docker](https://docs.docker.com/)）：

```bash
docker run --name aomex-redis -p 6379:6379 -d redis:7
```

看到容器在跑之后，本机 `127.0.0.1:6379` 即可给下面的示例用。生产环境请改用你自己的 Redis 地址、密码和库号，不要把开发用的无密码实例暴露到公网。

推送仍然是尽力送达。Redis 显示发布成功，不等于每一台机器都已经推完，更不等于浏览器已经显示。重要状态请落库，客户端用 HTTP 补齐。

## 单机继续用内存 Hub

不传 `hub` 时自动用内存实现。单机、本机联调保持 `src/ws.ts` 不写 `hub` 即可。

限制要记牢：进程 A 里 `room().send`，打不进进程 B 上的连接。Web 和 Console 若是两个进程，Console 里怎么 send，浏览器也收不到。

若你明确要改本机一次扇出多少条连接，可以手动传入内存 Hub。一般不用动：

```typescript
import { MemoryHub, WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  hub: new MemoryHub({ fanoutBatchSize: 256 }), // [!code highlight]
  mount: [channels('./src/channels')],
});
```

`fanoutBatchSize` 默认 `256`。房间里人特别多时，框架会分批往本机连接写，避免一次占满。数字越大，单批推得越多。没有测量数据时保持默认。

## 上多机：换成 RedisHub

安装：

```bash
pnpm add @aomex/websocket-redis-hub
```

每台机器仍在本地维护「本机有哪些连接、各自在哪些房间」。跨机器的广播走 Redis。某个房间在本机已经没人了，就会停止接收这个房间的跨机消息，避免空订。

打开 `src/ws.ts`，传入 `hub`：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { RedisHub } from '@aomex/websocket-redis-hub';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  hub: new RedisHub({ // [!code focus:8]
    host: '127.0.0.1',
    port: 6379,
    password: process.env.REDIS_PASSWORD,
    db: 2,
    channel: 'aomex:websocket:hub',
    fanoutBatchSize: 512,
  }),
  mount: [channels('./src/channels')],
});
```

`host` / `port` / `password` / `db` 和平时配 ioredis 一样，完整选项见 [ioredis RedisOptions](https://github.com/redis/ioredis/blob/main/API.md)。本地 Redis 没设密码时，删掉 `password` 这一行。

`channel` 是发布订阅的频道**前缀**，默认 `aomex:websocket:hub`。多个项目共用一个 Redis 时，务必改成互不冲突的名字，否则两个项目的广播会串台。实际频道是 `{前缀}:a`（发给所有人）和 `{前缀}:r:{房间名}`（发给某一个房间）。

所有要互通的进程（各个 Web 副本、要推送的 Console）必须用同一个 Redis、同一个 `channel` 前缀。有一台写错前缀，那一台就收不到别人的广播。

`fanoutBatchSize` 含义与内存 Hub 相同，默认 `256`。上面示例写成 `512` 只是演示可以改，不是必须。

用了 Socket.IO 传输，也不要再挂 Socket.IO 官方的 Redis adapter。房间和广播只认 aomex 的 `hub`，叠两套等于埋雷。

构造 `new RedisHub(...)` 时还不会立刻连上 Redis。第一次有人连上 WebSocket，或你第一次 `room().send` 时，才会去连。Redis 没起来时，握手或推送会失败，日志里能看到传输或 Hub 初始化相关错误。

改完 `src/ws.ts` 后重启 HTTP 入口。浏览器仍按原来的地址连接。单机时，进房、聊天应和换 Hub 之前一样能用。差别要等到第二个进程来推送时才看得出来。

## 用两个进程确认跨机推送

单机开发时，你可以开两个终端模拟「Web」和「另一个推送进程」。两边的 `src/ws.ts` 必须是同一套 Redis 配置。

1. 终端 A：照常启动 HTTP 入口（已 `attach`）。
2. 浏览器连上，并 `join` 到某个房间，例如 `lobby`。
3. 终端 B：不要再 `attach`、不要再 `listen` 同一个端口。用一小段脚本只负责 import 并推送。

先确保 Channel 里已经有人能进 `lobby`。然后在项目根目录建临时文件 `scripts/push-lobby.ts`：

```typescript
// scripts/push-lobby.ts
import { ws } from '../src/ws';

await ws.room('lobby').send('system.notice', { text: '来自另一个进程' });
```

在项目根目录执行：

```bash
node --import tsx/esm scripts/push-lobby.ts
```

Console 正式写法见下一节。这里只是让你看见：第二个进程没有浏览器连接，但只要 Redis 和前缀一致，终端 A 上的浏览器仍能收到 `system.notice`。

若浏览器没反应，按这个顺序查：

| 现象 | 先看什么 |
| --- | --- |
| 第二个进程一推就报连不上 Redis | Redis 没启动，或 host / port / 密码不对 |
| 第二个进程不报错，浏览器没消息 | 浏览器没 `join` 那个房间，或两边 `channel` 前缀不一致 |
| 单机聊天正常，一换 Redis 就全挂 | Redis 地址错了，或防火墙拦了 6379 |

当时不在线的客户端收不到。下次打开页面用 HTTP 把状态拉齐即可。

## Console 跨进程推一把

套路和入口篇一样：`ws` 单独文件导出。Web 进程负责 `attach`。Console **只 import，绝不 attach**。两边构造时都传入同一套 `RedisHub` 配置，通常就是同一份 `src/ws.ts`。

在 Console 指令的 `action` 里：

```typescript
// 例如 src/commanders/notify.cmd.ts
import { ws } from '@/ws';

await ws.room('lobby').send('system.notice', { text: '今晚 23:00 维护' });
await ws.all.send('system.notice', { text: '今晚 23:00 维护' });
```

发送前会等到 Hub 就绪。Console 入口怎么写指令，见 [Console 应用入口](/zh/console/) 和 [自定义指令](/zh/console/commander)。

不要在 `src/cli.ts` 或指令文件顶层调用 `ws.attach(...)`。Console 进程没有那份给浏览器用的 HTTP Server，attach 了也对不上。

## 本机快照里多出来的数字

换成 Redis Hub 之后，`await ws.stats()` 的 `subscribedRooms` 不再恒为 `0`，而是本机当前正在接收的房间频道数。`onMetric` 里也可能出现 `publish`、`subscribe`、`unsubscribe`。这些都是本机视角，不是把集群所有机器加总。

## 多进程怎么起

多副本、PM2、`clusterListen` 怎么选，见 [多进程与扩容](/zh/advanced/cluster)。无论用哪一种，只要出现「推送进程」和「握着浏览器连接的进程」不是同一个，就要上 Redis Hub。

attach 和推送写法仍以 [应用入口](/zh/websocket/) 为准。协议怎么连，见 [传输层](/zh/websocket/transport)。
