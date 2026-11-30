# Agent activity integrations

Kyurem records the latest outcome reported for each configured source. The sync command sends only `ok` or `error`; the gateway supplies the timestamp. It does not read prompts, transcripts, settings, API keys, or agent files. Sync does not register a tool as an A2A upstream. The latest activity is per gateway process and clears on restart, even when traces are stored in ClickHouse.

## Configure one source

1. Choose a source ID from the table below. Provision a distinct, high-entropy bearer token for it. Pass the token to the gateway through the named environment variable, not as YAML text. Enable management and give it its own `KYUREM_MANAGEMENT_AUTH_TOKEN`, different from every caller and producer token.
2. Add the following to your existing gateway configuration, preserving its other management settings:

   ```yaml
   management:
     enabled: true
   integrations:
     tokens:
       claude-code: KYUREM_SYNC_CLAUDE_CODE
   ```

   For Claude Code, set `KYUREM_SYNC_CLAUDE_CODE` in the **gateway** environment. A different source can use any valid, separate variable name. Start or restart the gateway with that configuration. Omit `integrations.tokens` to disable reporting; the catalog remains visible.

3. On the sender, set `KYUREM_SYNC_TOKEN` to the same source token and run:

   ```sh
   kyurem sync --source claude-code --url http://127.0.0.1:8082 --outcome ok
   ```

   To report a failed run, use `--outcome error`. The origin is the gateway management listener, not the A2A listener or a URL ending in `/api`. Use HTTPS for remote connections. `Synced claude-code` means the gateway accepted the report. It does not prove the vendor ran anything.

4. In dashboard **Settings**, enter the separate management token. Open **Integrations** to see the result and timestamp. A source token can only write for its configured source; it cannot list activity or access dashboard data.

## Included presets

All ten support the manual sender. The optional [Claude Code hooks](integrations/claude-code.md) also automate completed-response and API-error reports; they are never installed automatically. No native automation is verified for the other presets. The `omp` and `pi` labels do not imply support for a particular upstream project or version.

| Tool | Source ID | Reporting |
|---|---|---|
| Claude Code | `claude-code` | Manual or [opt-in hooks](integrations/claude-code.md) |
| Codex | `codex` | Manual |
| Hermes | `hermes` | Manual |
| OpenCode | `opencode` | Manual |
| T3 Code | `t3code` | Manual |
| Cursor | `cursor` | Manual |
| Devin | `devin` | Manual |
| Antigravity | `antigravity` | Manual |
| omp | `omp` | Manual |
| pi | `pi` | Manual |

Run `kyurem sync --help` for the current binary's catalog. From the source checkout, `make sync-check` builds and starts a temporary gateway and verifies a report and readback for each preset using fixture credentials; it does not contact vendors.
