# naka-lite-game-kit-init

NAKALITE game kit: everything a game team needs to build a multiplayer web game and join the platform. One copy here, pulled into every game project, so a fix made once reaches all games.

Start with [`game-integration-guide.md`](game-integration-guide.md) (platform contract, deploy on Render or on your own host), then [`GAME-STARTER.md`](GAME-STARTER.md) (stack, netcode, rooms, Definition of Done).

| File | Copy it to | What it is |
|---|---|---|
| `game-integration-guide.md` | read it | platform contract: launch token, API, results, deploy, checklists |
| `GAME-STARTER.md` | read it | how to build the game: stack, folder layout, netcode, WebSocket URL, `/healthz`, rooms |
| `GAME-SPEC.template.md` | your docs | the one-page spec to fill in for each game |
| `naka-platform.ts` | your game **server** | identify, report the result (retried, kept in a store), rank helper |
| `naka-platform.client.ts` | your game **client** | read and remove the launch token, `postMessage` to the platform |
| `naka-platform.test.ts` | optional | tests of the kit (`node --experimental-strip-types --test`, Node 22+) |

The kit has no dependencies. Server side, five lines:

```ts
import { createNakaPlatform, fileResultStore } from './naka-platform';
import fs from 'node:fs';

const naka = createNakaPlatform({ apiUrl: process.env.NAKA_API_URL!, serverKey: process.env.NAKA_SERVER_KEY!, store: fileResultStore('./pending-results.json', fs) });
setInterval(() => void naka.flushPending(), 60_000); void naka.flushPending();

// a player joins:  const { player, session } = await naka.identify(launchToken);   // session.roster = who may sit
// the match ends:  await naka.reportResult({ sessionId, startedAt, endedAt, players: [{ userId, rank }, ...] });
```

## Use it in a game project

The kit lives in each game at `docs/game-kit/` (paths inside the docs assume that). Add it once with `git subtree`, so the files are plain files in the game repo (no submodule auth needed on Render or other build hosts):

```bash
git subtree add --prefix docs/game-kit https://github.com/kosdesign/naka-lite-game-kit-init.git main --squash
```

Pull the latest kit later:

```bash
git subtree pull --prefix docs/game-kit https://github.com/kosdesign/naka-lite-game-kit-init.git main --squash
```

`naka-platform.ts` and `naka-platform.client.ts` are copied into the game's own `server/` and `client/` folders. After a pull, diff them against your copies and carry over the changes.

## Change the kit

Fix things here, not in a game's `docs/game-kit/` copy (or push a game's change back with `git subtree push --prefix docs/game-kit <this repo> <branch>` and open a PR). Run the tests before pushing:

```bash
node --experimental-strip-types --test naka-platform.test.ts
```

Write each change in [`CHANGELOG.md`](CHANGELOG.md) so game teams know what to update.
