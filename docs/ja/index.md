---
layout: home

hero:
  name: Aomex
  text: 型安全な Node.js フレームワーク
  tagline: Web の API と Console のコマンドが、同じミドルウェアを使います。クエリ文字列、リクエストボディ、パスパラメータは、ルールで先にチェックしてから業務コードに入ります。エディタは型を推論し、宣言へジャンプし、補完できます。
  actions:
    - theme: brand
      text: はじめる
      link: /ja/starting/installation
    - theme: alt
      text: GitHub
      link: https://github.com/aomex/aomex

features:
  - title: TypeScript が通しで効く
    details: ミドルウェアをルートに載せると、ctx に足されたフィールドが後ろの action に現れます。エディタは補完でき、宣言箇所へもジャンプできます。
  - title: ミドルウェアは一組、使う場所は二つ
    details: HTTP の API とターミナルのコマンドが、同じ載せ方を使います。データベースやキャッシュの呼び出しは一度書けば、Web と Console の両方から呼べます。
  - title: 入力を先に検証してから業務へ
    details: クエリ文字列、リクエストボディ、パスパラメータは先にルールを通します。通らなかったリクエストはコードに入れず、型も宣言した形に絞られます。
  - title: 業務サービスは必要になったら読み込む
    details: combineServices でサービスを登録します。最初に呼ばれたときに作成し、終了時にまとめて解放します。どちら側からも同じ名前で呼べます。
  - title: 使うときだけ入れる
    details: ログイン、キャッシュ、ログ、レート制限、CORS、定期タスク、API ドキュメントは、それぞれ独立した @aomex/* パッケージです。プロジェクトで使うものだけ入れます。
  - title: Node ≥ 26.13
    details: スキャフォールドとフレームワークは、どちらも Node.js 26.13.0 以上が必要です。Node を入れたら、「はじめる」からスキャフォールドで最初のプロジェクトを起こします。
---
