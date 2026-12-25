---
layout: home

hero:
  name: Aomex
  text: 类型安全的 Node.js 框架
  tagline: Web 接口和 Console 指令共用同一套中间件。查询串、请求体、路径参数先按规则检查，再进业务代码，编辑器能推导类型、能跳转、能补全。
  actions:
    - theme: brand
      text: 开始使用
      link: /zh/starting/installation
    - theme: alt
      text: GitHub
      link: https://github.com/aomex/aomex

features:
  - title: TypeScript 贯穿
    details: 中间件挂到路由上之后，往 ctx 上挂的字段会出现在后面的 action 里。编辑器能补全，也能跳到声明处。
  - title: 一套中间件，两处用
    details: HTTP 接口和终端指令用同一种挂载方式。查库、缓存写一次，Web 和 Console 都能调。
  - title: 输入先验，再进业务
    details: 查询串、请求体、路径参数先过规则。没过关的请求进不了你的代码，类型也会收成声明过的形状。
  - title: 业务服务按需加载
    details: 用 combineServices 登记服务。第一次调用时再创建，关停时统一释放。两边都用同一套名字调用。
  - title: 用到再装
    details: 登录、缓存、日志、限流、跨域、定时任务、接口文档都在独立的 @aomex/* 包里。项目用到哪个再装哪个。
  - title: Node ≥ 26.13
    details: 脚手架和框架都要求 Node.js 26.13.0 或更高。装好 Node 后，点「开始使用」用脚手架拉起第一个项目。
---
