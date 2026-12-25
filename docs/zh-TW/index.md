---
layout: home

hero:
  name: Aomex
  text: 型別安全的 Node.js 框架
  tagline: Web 介面和 Console 指令共用同一套中介軟體。查詢串、請求體、路徑引數先按規則檢查，再進業務程式碼，編輯器能推導型別、能跳轉、能補全。
  actions:
    - theme: brand
      text: 開始使用
      link: /zh-TW/starting/installation
    - theme: alt
      text: GitHub
      link: https://github.com/aomex/aomex

features:
  - title: TypeScript 貫穿
    details: 中介軟體掛到路由上之後，往 ctx 上掛的欄位會出現在後面的 action 裡。編輯器能補全，也能跳到宣告處。
  - title: 一套中介軟體，兩處用
    details: HTTP 介面和終端指令用同一種掛載方式。查庫、快取寫一次，Web 和 Console 都能調。
  - title: 輸入先驗，再進業務
    details: 查詢串、請求體、路徑引數先過規則。沒過關的請求進不了你的程式碼，型別也會收成宣告過的形狀。
  - title: 業務服務按需載入
    details: 用 combineServices 登記服務。第一次呼叫時再建立，關停時統一釋放。兩邊都用同一套名字呼叫。
  - title: 用到再裝
    details: 登入、快取、日誌、限流、跨域、定時任務、介面文件都在獨立的 @aomex/* 包裡。專案用到哪個再裝哪個。
  - title: Node ≥ 26.13
    details: 腳手架和框架都要求 Node.js 26.13.0 或更高。裝好 Node 後，點「開始使用」用腳手架拉起第一個專案。
---
