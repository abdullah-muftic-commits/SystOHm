# Demo in GitHub Codespaces

A ready-to-use demo of SystOHm Connect with fictional data, for showing the platform to colleagues.
Not for real data: the database, files and settings live inside the codespace.

## Start a demo

1. On the repository page: **Code → Codespaces → Create codespace on main**.
2. Wait until the terminal shows “SystOHm Connect is running” (about 5–8 minutes the first time:
   it installs everything, loads the demo data and builds the app).
3. To share it: **Ports** tab → right-click **3000** and **1234** → **Port Visibility → Public**
   (the setup tries to do this automatically; GitHub sometimes does not allow it).
4. Open the address shown in the terminal — `https://<codespace-name>-3000.app.github.dev` — and sign
   in with a demo account, for example `wg1.leader@demo.systohm.example`, password
   `systohm-demo-2026`. The sign-in page lists every demo account and role.

Use that `app.github.dev` address rather than `localhost:3000`: live editing connects to the
codespace address for port 1234.

## Every time after that

Open the codespace again from <https://github.com/codespaces>. The app starts by itself (about
20 seconds), with your demo data as you left it.

## Commands

| Command | What it does |
| --- | --- |
| `npm run demo` | Restart everything. After `git pull` it also installs new dependencies, updates the database and rebuilds the app. |
| `npm run demo:stop` | Stop the app (the database keeps running). |
| `npm run demo:reset` | Delete all demo data, load fresh demo data and restart. |

Logs: `.devcontainer/logs/` (`web.log`, `realtime.log`, `worker.log`, `build.log`).

## Good to know

- The codespace stops after 30 minutes without use (Settings → Codespaces → Default idle timeout).
  Stop it yourself from <https://github.com/codespaces> to save your free monthly hours.
- Deleting the codespace deletes the demo data. A new codespace sets everything up again.
- Anyone with the public link can sign in with the listed demo accounts — fine for fictional data,
  but do not upload real documents.
- To work on the code with instant reloads instead: `npm run demo:stop`, then `npm run dev`,
  `npm run realtime` and `npm run worker` in three terminals.
