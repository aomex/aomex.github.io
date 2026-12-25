---
outline: deep
---

# 时段业务额度

「每个用户每天发 10 条短信」「试用账号 1 小时内只能调 API 100 次」——按**业务键**在一段时间内扣额度，满了等到窗 / 日历桶过期再放开。这和按 IP 卡 QPS 的 [请求限速](/zh/web/security/rate-limit)、登录撞库冷却的 [尝试次数限制](/zh/web/security/attempt-limit) 不是同一层。

`@aomex/quota` 只管计数（落在共享 [`Caching`](/zh/core/cache)），**不负责**真正发信或调下游。流程是：先 `consume` → 再做业务；业务失败用返回的 `refund()` 退回这一笔。要展示剩余额度用只读的 `usage`，别拿它当闸门。

```bash
pnpm add @aomex/quota
```

## 组合根建一份实例

在服务层创建一次。`store`、`limit`、`window` 都必填。

相对窗口：首次 `consume` 起算，窗内**不**续期，到期整窗清零——适合「从第一次调用起算 N 分钟」：

```typescript
// src/services/sms-quota.service.ts
import { Quota } from '@aomex/quota';
import { cache } from '@/services/cache.service';

// [!code focus:5]
export const smsQuota = new Quota({
  store: cache,
  limit: 10,
  window: { mode: 'relative', duration: '1h' },
});
```

`limit` 是窗口内允许的消耗总量（正整数）。`window.duration` 接受 [`DurationInput`](/zh/core/cache#时长-durationinput)；毫秒小数会**向上取整**。

## 发短信：consume → 业务 → 失败 refund

键由**你**规范化后传入（用户 ID、手机号等），空串会抛错。默认一次扣 1；不够整次拒绝、**不**部分扣。

```typescript
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import { smsQuota } from '@/services/sms-quota.service';
import { sendSms } from '@/services/sms.service';

export const router = new Router();

router.post('/sms/send', {
  mount: [
    body({
      phone: rule.string(),
      text: rule.string(),
    }),
  ],
  action: async (ctx) => {
    // [!code focus:18]
    const gate = await smsQuota.consume(ctx.body.phone);
    if (!gate.allowed) {
      // retryAfter：当前窗 / 桶剩余毫秒
      ctx.throw(429, {
        code: 'SMS_QUOTA',
        message: '今日发送次数已用完',
      });
    }

    try {
      await sendSms(ctx.body.phone, ctx.body.text);
    } catch (err) {
      await gate.refund(); // 同一笔再调一次是空操作
      throw err;
    }

    ctx.send({ remaining: gate.remaining });
  },
});
```

语义要点：

- `allowed: false` 带 `retryAfter`——不要再打下游。
- `allowed: true` 时已扣额；`remaining` / `count` 含本次。
- `refund()` 只退**这一笔**凭证：不删键、不续期；窗 / 日历桶已经换过时也不改当前计数。成功路径**不必**调 refund。

一次扣多份（例如「一次接口扣 3 个积分」）传第二参数；须为正整数且 `<= limit`，否则抛错：

```typescript
const gate = await smsQuota.consume(userId, 3);
```

## 按自然日 / 整点小时：calendar

要和时区日历对齐（「上海时区每天 0 点换桶」）用 `mode: 'calendar'`：

| `unit` | 行为                                   |
| ------ | -------------------------------------- |
| `day`  | 该时区自然日 0:00 分桶，次日 0:00 换桶 |
| `hour` | 该时区当前整点小时分桶，下一整点换桶   |

```typescript
export const dailyApiQuota = new Quota({
  store: cache,
  limit: 1000,
  window: {
    // [!code focus:4]
    mode: 'calendar',
    unit: 'day',
    timeZone: 'Asia/Shanghai',
  },
});
```

`timeZone` 省略时固定为**构造瞬间**的运行环境时区（`Temporal.Now.timeZoneId()` / `TZ`）。换环境部署时显式传 IANA 名更稳。非法时区构造会抛错。

日历模式下缓存键按主体 + unit + timeZone 固定，当前桶写在哈希字段里——跨日不换键，额度到点自动切桶。

## 展示剩余：usage（只读）

查当前窗 / 当前日历桶已经用了多少、还剩多少、多久清零——**不扣额**。适合仪表盘、「今日还可发 N 条」这类展示；**不能**代替 `consume` 做闸门，也不要「先 `usage` 再决定是否 `consume`」（并发会穿）。

```typescript
router.get('/sms/quota', {
  action: async (ctx) => {
    // [!code focus:6]
    const view = await smsQuota.usage(ctx.auth.user.phone);
    ctx.send({
      count: view.count,
      remaining: view.remaining,
      resetAfter: view.resetAfter,
    });
  },
});
```

返回字段：

| 字段         | 含义                                                                   |
| ------------ | ---------------------------------------------------------------------- |
| `count`      | 当前窗 / 当前日历桶内已消耗次数                                        |
| `remaining`  | 剩余可消耗（`limit - count`，下限 0）                                  |
| `resetAfter` | 预计清零前的剩余毫秒；相对窗尚未开窗时为 **0**；日历窗为当前桶剩余时长 |

不含 `allowed`——要不要放行只看 `consume` 的结果。

## 管理端清零：reset

清掉该键当前窗 / 当前日历桶的计数（客服解锁、运营补发额度）：

```typescript
await dailyApiQuota.reset(userId);
```

`reset` 不管历史窗；只动「现在」这一桶。

## 构造选项

### store

计数落在这份 [`Caching`](/zh/core/cache)。多进程 / 多副本必须共享同一后端（常见 Redis），否则额度只在本机生效。

### limit

窗口内允许的消耗上限（按 `amount` 累加）。须为正整数。

### window

| `mode`     | 什么时候用                         |
| ---------- | ---------------------------------- |
| `relative` | 从首次消耗起算固定时长，窗内不续期 |
| `calendar` | 对齐时区自然日 / 整点小时          |

### keyPrefix

缓存键前缀片段，默认 **`quota`**。同一 `Caching` 上多套互不相关的额度业务时换成自己的前缀。

```typescript
new Quota({
  store: cache,
  limit: 50,
  window: { mode: 'calendar', unit: 'day', timeZone: 'UTC' },
  keyPrefix: 'trial-api-quota', // [!code highlight]
});
```

## 和限流、尝试次数怎么分工

| 场景                             | 用什么                                    |
| -------------------------------- | ----------------------------------------- |
| 接口被刷、按 IP / API Key 卡 QPS | [请求限速](/zh/web/security/rate-limit)        |
| 同一账号密码试错、撞线冷却       | [尝试次数限制](/zh/web/security/attempt-limit) |
| 业务时段额度（日发信、试用积分） | **本页** `Quota`                          |

三者都依赖共享 `Caching`；键空间不同，可挂同一实例。

## 下一步

- [尝试次数限制](/zh/web/security/attempt-limit)
- [请求限速](/zh/web/security/rate-limit)
- [缓存](/zh/core/cache)（`atomic` 哈希字段）
- [统一入口 Auth](/zh/web/auth/)
