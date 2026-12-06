# Checks

Headless numeric checks, one per milestone, plus the balance oracle. They drive
the real game through `window.__dbg` (enabled by `#debug`) in system Chrome.

    pnpm dev --port 5199 --strictPort          # in one terminal
    npm i --no-save playwright-core            # once, anywhere on NODE_PATH
    node tools/checks/m3.mjs /tmp/shots        # arg = screenshot path prefix
    node tools/checks/oracle.mjs normal 0.7 8 1   # difficulty, bot skill, speed, runs

`m1.mjs` also takes a query (`'?webgl=1'` for the WebGL2 fallback) and
`--novsync`. The oracle autopilot clears Normal in about 4–5 minutes.
