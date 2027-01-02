# AGENTS.md

## Project

EMDR BilateralBound — web-платформа для EMDR-терапии.
Monorepo с npm workspaces: `packages/server-core`, `packages/web-client`, `packages/shared`.

## Prerequisites

Node.js v22+ (see `.nvmrc`). Install via nvm: `nvm install && nvm use`.

## Setup

```bash
npm ci             # install locked workspace deps
npm run dev        # dev server on port 3000
```

## Commands

```bash
npm run lint              # ESLint (flat config)
npm run lint:fix          # ESLint auto-fix
npm run lint:css         # Stylelint
npm run format           # Prettier
npm test                 # E2E tests
npm run test:local       # E2E against localhost:3000
npm run test:unit        # Unit tests
npm run build            # Production build
```

## Architecture

- `packages/server-core` — Node.js + Express + WebSocket server
- `packages/web-client` — Vanilla JS client, webpack build
- `packages/shared` — shared deterministic physics engine

## Conventions

- Ответы на русском. Code comments in English.
- i18n: edit `src/i18n/`, never edit `public/js/i18n/` directly (codegen).
- Don't touch `packages/shared/physics-engine.js`, WS routing or broadcast logic without explicit instruction.

## BilateralBound releases

- Reconnect fixes and verified production releases to both emdrbilateral.online and emdrbilateral.ru are authorized without repeated confirmation. This permission is specific to BilateralBound.
- Work on main. Run npm run check, npm run test:home and npm run test:local against an isolated local server before pushing. For reconnect changes also check mobile recovery and bounded retries.
- Push to main once. Deploy to Production checks the release and automatically deploys both sites. Monitor the workflow and verify both domains. Never start a second deployment during a run.
- Back up each production service, wait for connected participants to leave before restarting, then verify health and a controller/viewer session on each domain. Roll back on failure.

## SEO и аналитика

Для проверки SEO и аудитории сначала прочитайте [docs/seo.md](docs/seo.md). Откройте Google Chrome в профиле snjq (фиолетовая S), используйте авторизованные вкладки Search Console, Яндекс Вебмастера и Метрики. Проверьте оба домена отдельно.
