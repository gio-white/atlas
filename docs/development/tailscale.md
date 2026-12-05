# Use Atlas from your phone (Tailscale)

Atlas runs on your own computer and listens only on `127.0.0.1` ([decision 0001](../decisions/0001-local-first-single-user.md)).
[Tailscale](https://tailscale.com) makes it reachable from your other devices (your phone, a
laptop) without putting it on the public internet ([decision 0011](../decisions/0011-remote-access-through-tailscale.md)).
No code or configuration in Atlas changes for this.

## How it works

Tailscale is a private network between the devices signed in to your Tailscale account. Your
phone can reach your computer as if both were on the same Wi-Fi, from anywhere. `tailscale serve`
gives the computer a private HTTPS address on that network, such as
`https://my-computer.tail1234.ts.net`, and passes each request to Atlas on `127.0.0.1:8000`.
Only your own devices can open that address, so Atlas still needs no login.

## What you need

- A Tailscale account. The free Personal plan is enough.
- The Tailscale app on the computer that runs Atlas and on each device you use it from, all
  signed in to the same account.
- The computer switched on and awake, with Atlas running. When it sleeps, Atlas is unreachable.

## One-time setup

1. Install Tailscale on the computer and on your phone, and sign in on both.
2. Build the web app once, so `atlas serve` serves it on port 8000 (the Vite dev server on 5173
   is for UI development only):

   ```bash
   cd web && pnpm install && pnpm build
   ```

3. Start Atlas:

   ```bash
   uv run atlas serve
   ```

4. Share it on your Tailscale network, in the background:

   ```bash
   tailscale serve --bg 8000
   ```

   The first time, Tailscale asks you to enable HTTPS certificates for your network; follow the
   link it prints. The command then prints the address.

5. Open that address on your phone and add it to the home screen.

`tailscale serve status` shows what is shared; `tailscale serve reset` stops sharing. The
sharing setting survives restarts, so step 4 is needed only once.

## Day to day

- Atlas must be running (`uv run atlas serve`) for the address to work.
- After pulling changes that touch `web/`, run `pnpm build` again and restart `atlas serve`, or
  the phone keeps the old UI.
- Set `ATLAS_TZ` if the computer's time zone is not the one you live in
  ([configuration](../architecture/configuration.md)).

### Start Atlas automatically (optional)

On macOS, a LaunchAgent starts Atlas at login. Save this as
`~/Library/LaunchAgents/app.atlas.serve.plist`, with your paths, then run
`launchctl load ~/Library/LaunchAgents/app.atlas.serve.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>app.atlas.serve</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/YOU/.local/bin/uv</string>
    <string>run</string><string>--directory</string><string>/Users/YOU/code/atlas</string>
    <string>atlas</string><string>serve</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
```

On Linux, a systemd user service does the same. Save as `~/.config/systemd/user/atlas.service`,
then run `systemctl --user enable --now atlas`:

```ini
[Unit]
Description=Atlas

[Service]
WorkingDirectory=%h/code/atlas
ExecStart=%h/.local/bin/uv run atlas serve
Restart=on-failure

[Install]
WantedBy=default.target
```

## Backups

Your data is the one SQLite file at `ATLAS_DB`. Back it up with
`uv run atlas export > atlas-backup.json` ([CLI](../architecture/cli.md)).

## Moving to a cloud host later

Because all data is one file, moving is short:

1. Deploy Atlas to the host with a persistent disk for `ATLAS_DB`, and build `web/` there.
2. On the computer: `uv run atlas export > atlas-backup.json`.
3. On the server: `uv run atlas import atlas-backup.json --replace` (or copy the SQLite file).
4. Keep it private by installing Tailscale on the server and running `tailscale serve` there, or
   put a login in front of it before exposing it publicly (Atlas has none). Exposing it
   publicly needs a new decision replacing 0011.
5. On the computer: `tailscale serve reset`, and point your phone at the new address.
