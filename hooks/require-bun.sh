#!/bin/sh
# Every other hook of this plugin is run by Bun. When Bun cannot be found, each of them fails
# to start, and Claude Code treats that as a non-blocking error: the session goes on with no
# guard at all and nothing on screen says so. This check is written in plain sh so that it
# runs precisely when Bun does not. Its messages hold no double quote and no backslash, so
# they need no escaping inside the JSON.

command -v bun >/dev/null 2>&1 && exit 0

if [ -x "$HOME/.bun/bin/bun" ] || [ -x "$HOME/.bun/bin/bun.exe" ]; then
  cause="Bun is installed in ~/.bun/bin, but Claude Code was started before Bun was on its PATH. Quit Claude Code completely, on Windows including its icon in the notification area, then restart it."
else
  cause="Install Bun, then quit Claude Code completely and restart it so that it reads the new PATH. Windows, in PowerShell: irm bun.sh/install.ps1 | iex. macOS and Linux: curl -fsSL https://bun.sh/install | bash. Other ways: https://bun.sh/docs/installation."
fi

printf '{"systemMessage":"ccgh: its hooks are not running, because Bun cannot be found. %s","hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"The ccgh plugin cannot run its hooks in this session because Bun is not on the PATH: none of its guards is enforced, neither the refusal to commit on the default branch, nor the home every change needs, nor the protected generated fields. Tell the user before any work that relies on them, and follow those rules yourself. %s"}}\n' "$cause" "$cause"
