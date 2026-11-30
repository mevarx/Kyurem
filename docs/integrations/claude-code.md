# Claude Code activity hooks

This recipe enables automatic reports for Claude Code's main response turns. `Stop` reports a finished response as `ok`; `StopFailure` reports a turn ending in an API error as `error`. A completed response does **not** mean the code or task was correct. User interrupts and individual tool failures are not reported by this recipe. These semantics follow the [Claude Code hook reference](https://code.claude.com/docs/en/hooks).

1. Configure the `claude-code` source in [Kyurem](../integrations.md#configure-one-source). Ensure `kyurem` is in the CLI's `PATH`. Give the Claude Code process only the source's `KYUREM_SYNC_TOKEN`, not the gateway's management bearer.
2. Review [`claude-code.hooks.json`](../../config/integrations/claude-code.hooks.json). Update both URLs if your management listener differs, using HTTPS for a remote host. To try the recipe without changing your Claude Code settings, pass the file for one session:

   ```sh
   claude --settings /path/to/claude-code.hooks.json
   ```

   Make a harmless request and check **Integrations → Claude Code** in Kyurem. To enable it for a trusted project, merge the two hook entries into that project's settings; don't replace other hooks or check tokens into Git. Remove these entries to turn off reporting.
3. The local commands ignore the Claude hook payload. They send only the preset and outcome. Kyurem does not read the transcript or capture the API error text. If a hook cannot reach the gateway, the underlying Claude turn still has its original outcome; diagnose the sender separately with `kyurem sync`.

**Verified scope:** Windows with Claude Code `2.1.325` and the Kyurem `v0.3.0` CLI. A real Claude CLI emitted both hook events with a localhost model fixture; a real Kyurem gateway accepted and returned both outcomes. No hosted Anthropic API, account, or other operating system was used in that check. The recipe ships in the `v0.3.1` source tree; it is not installed by the gateway binary and is off until you configure it.
