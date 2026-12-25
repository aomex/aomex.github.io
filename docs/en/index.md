---
layout: home

hero:
  name: Aomex
  text: Type-safe Node.js framework
  tagline: Web APIs and Console commands share the same middleware. Query strings, request bodies, and path parameters are checked against rules before they reach business code, so the editor can infer types, jump to declarations, and autocomplete.
  actions:
    - theme: brand
      text: Get started
      link: /en/starting/installation
    - theme: alt
      text: GitHub
      link: https://github.com/aomex/aomex

features:
  - title: TypeScript throughout
    details: After you mount middleware on a route, fields that middleware adds on ctx show up in later actions. The editor can autocomplete them and jump to the declaration.
  - title: One middleware stack, two places
    details: HTTP APIs and terminal commands use the same mount style. Write database and cache access once, then call it from Web and Console.
  - title: Validate input first
    details: Query strings, request bodies, and path parameters go through rules first. Requests that fail never reach your code, and types narrow to the shape you declared.
  - title: Business services load on demand
    details: Register services with combineServices. They are created on first call and released together on shutdown. Both sides call them by the same names.
  - title: Install when you need it
    details: Auth, cache, logging, rate limits, CORS, Cron, and API docs live in separate @aomex/* packages. Install the ones your project uses.
  - title: Node ≥ 26.13
    details: The scaffold and the framework both require Node.js 26.13.0 or later. After Node is installed, click Get started and use the scaffold to create your first project.
---
