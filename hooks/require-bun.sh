#!/bin/sh
# Every other hook of this plugin is run by Bun. When Bun cannot be found, each of them fails
# to start, and Claude Code treats that as a non-blocking error: the session goes on with no
# guard at all, and at most a shell error says that one hook failed, never that all of them
# are off. This check is written in plain sh so that it runs precisely when Bun does not. Its
# messages hold no double quote and no backslash, so they need no escaping inside the JSON;
# commands sit between backquotes so that no punctuation sticks to them when copied.

command -v bun >/dev/null 2>&1 && exit 0

if [ -x "$HOME/.bun/bin/bun" ] || [ -x "$HOME/.bun/bin/bun.exe" ]; then
  cause='Bun is installed in ~/.bun/bin, but it is not on the PATH Claude Code was started with. Start Claude Code again from a new terminal, or quit the desktop app completely, on Windows including its icon in the notification area, and reopen it. If this message comes back, add ~/.bun/bin to your PATH.'
else
  cause='Install Bun, then start Claude Code again from a new terminal, or quit the desktop app completely and reopen it, so that it reads the new PATH. On Windows, in PowerShell: `irm bun.sh/install.ps1 | iex`; on macOS and Linux: `curl -fsSL https://bun.sh/install | bash`; other ways: https://bun.sh/docs/installation'
fi

printf '{"systemMessage":"ccgh: its hooks are not running, because Bun cannot be found. %s","hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"The ccgh plugin cannot run its hooks in this session because Bun is not on the PATH: none of its guards is enforced, neither the refusal to commit on the default branch, nor the home every change needs, nor the protected generated fields. Tell the user before any work that relies on them, and follow those rules yourself. %s"}}\n' "$cause" "$cause"
