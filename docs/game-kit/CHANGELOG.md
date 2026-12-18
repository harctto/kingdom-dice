# Changelog

## 2026-12-18

- First version as its own repo (from Kingdom Dice `docs/game-kit/` + `docs/game-integration-guide.md`).
- GAME-STARTER: client WebSocket URL next to the page's folder (`wsUrlFor`), `VITE_WS_URL` override, trailing `/` on the game address; asset paths in TS must not start with `/`; `/healthz` route; Done items for subfolder hosting and `/healthz`.
- Guide: section 9.2 for hosting under `/games/<id>/` behind a prefix-stripping proxy (nginx example); `/healthz` in post-deploy checks.
- Spec template: game address, WebSocket location, health check.
- Repo moved to `kosdesign/naka-lite-game-kit-init`; use the new URL in `git subtree pull`.
