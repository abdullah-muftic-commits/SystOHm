# Demo in GitHub Codespaces

A ready-to-use demo of SystOHm Connect with fictional data, for showing the platform to colleagues.
Not for real data: the database, files and settings live inside the codespace.

## Start a demo

1. [Open the demo](https://codespaces.new/abdullah-muftic-commits/SystOHm/tree/main?quickstart=1)
   and choose **Create codespace**, or **Resume** if you already have one.
2. Wait for “SystOHm Connect is running”. The first launch installs dependencies, loads the
   fictional data and builds the app. It can take several minutes.
3. In **Ports**, open **3000** in your browser. Sign in as `wg1.leader@demo.systohm.example`
   with the password `systohm-demo-2026`. The sign-in page lists every demo account and role.

Use the forwarded `app.github.dev` address. Live editing connects through port **1234**.

## Update an existing demo

Save any local changes first. In the Codespace terminal, run these commands once.

```bash
git fetch origin
git switch main
git pull --ff-only
```

Run **Codespaces: Rebuild Container** from the command palette to pick up the new startup hooks.
A rebuild keeps the demo data (`.devcontainer/data`) and workspace files. To try the app immediately
without rebuilding the container, run `npm run demo`.

## If the page shows HTTP ERROR 502

Codespaces created before 24 December 2026 used two containers, and GitHub's port forward could not
reach the app. Create a new codespace from the link above; it uses one container. Demo data does not
move across. To get by in an old one: in **Ports**, right-click **3000**, choose **Stop Forwarding Port**,
then **Add Port** and type `3000`. Do the same for `1234`.

## Every time after that

Reopen it from [your Codespaces](https://github.com/codespaces). The app starts automatically
with your saved data. The `app.github.dev` address only works while the codespace is running: if it stops
responding, reopen the codespace first, wait for “SystOHm Connect is running”, then use it again.
Reconnecting checks the web app, live editing and worker. Healthy services
keep running. A manual stop lasts until you run `npm run demo` or restart the Codespace.

## Share the demo

The startup scripts leave port visibility unchanged by default. To share with colleagues,
right-click **3000** and **1234** in **Ports** and choose **Port Visibility → Public** for each.
You can also run `SYSTOHM_DEMO_PUBLIC=true npm run demo` to request public ports automatically.
Anyone with the link can use the listed accounts. Use fictional data only and set both ports
back to **Private** when finished.

## Commands

| Command | What it does |
| --- | --- |
| `npm run demo` | Restart everything. After `git pull` it also installs new dependencies, updates the database and rebuilds the app. |
| `npm run demo:stop` | Stop the app (the database keeps running). |
| `npm run demo:reset` | Delete all demo data, load fresh demo data and restart. |

Logs: `.devcontainer/logs/` (`web.log`, `realtime.log`, `worker.log`, `build.log`, `db.log`, `address.log`).

## Good to know

- The codespace stops after 30 minutes without use (Settings → Codespaces → Default idle timeout).
  Stop it yourself from <https://github.com/codespaces> to save your free monthly hours.
- Deleting the codespace deletes the demo data. A new codespace sets everything up again.
- To work on the code with instant reloads instead: `npm run demo:stop`, then `npm run dev -- -p 3100`,
  `REALTIME_PORT=1235 npm run realtime` and `npm run worker` in three terminals. The browser still uses
  port 3000: `front-door.cjs` holds 3000 and 1234 and passes connections on to 3100 and 1235.
