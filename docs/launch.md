# Kyurem launch brief

This is a draft, not a launch announcement. See [local preview verification](releases/launch-preview.md) for what ran and which checks still block publication. Publish only after checking the candidate build and the links below. The existing [demo stack](../deploy/compose/docker-compose.yml) is for trusted local use, not public hosting.

## Product Hunt draft

**Tagline:** Trace and diagnose calls between AI agents

**Description:** Kyurem is a self-hosted A2A gateway. Route calls between compatible agents, see each handoff in one trace, and check which hop slowed down, failed, or failed over. Kyurem also records policy decisions and shows costs when an upstream reports token usage. Run the local demo to see an upstream fail and a fallback complete the same task.

**Who it’s for:** Engineers running multiple A2A agents who need to know which handoff failed, which rules were applied, and what the gateway did next.

**Maker comment:** I built Kyurem to make agent handoffs debuggable without teaching each agent how to route, trace, and retry its peer calls. The walkthrough starts with a real upstream error and shows what changed after failover. If you try it, I’d like to know which part of your own agent setup was hardest to connect or diagnose.

## Demo recording: 60–90 seconds

1. From a fresh checkout on Linux or macOS with Go, Node, GNU Make, Python and `uv` installed, run `make python-install dashboard-install`, then `make demo-m6`. Keep that terminal open.
2. Open the task URL printed by the script. Show that the task succeeded after a fallback. Open **Span events** and point out `kyurem.retry` and `kyurem.failover` in the same trace. This is a **recovered** task, not an unrecovered failed task; don't expect it in Overview's failed-task panel.
3. To show **Investigate → Open task → Jump to failing span**, first create a real unrecovered failure in a separate local fixture. If none is available, omit that part or explicitly label the browser fixture as simulated. Do not splice a simulated result into the real failover walkthrough as if it came from the same run.
4. Show an integration only after running it and reading the result back in Kyurem. Label the generic CLI sender **manual sync**; only claim a native workflow for a named tool, version, and platform that produced its own verified report.
5. Close the terminal with Ctrl+C. Check captures for credentials, hostnames, paths, and trace data not meant for publication.

## Sponsorship draft

Suggested text: “If Kyurem saves you time debugging agent handoffs, sponsorship helps cover test infrastructure, dependency maintenance, and verification of more agent integrations.” Add a funding link only after the maintainer confirms the account is active and approves the destination. Don't promise sponsorship tiers, support response times, or paid roadmap items without approval.

## Go / no-go

- [ ] Pass gateway race, configuration, dashboard, Python, and pinned A2A conformance checks on the candidate commit. Record the exact commit and report artifacts, and distinguish known limitations from skipped checks.
- [ ] Run `make demo-m6-check` from a fresh checkout. Verify the real task in the browser, not only a fixture route.
- [ ] Smoke-test candidate archives and verify the published platform matrix against the [release workflow](../.github/workflows/release.yml). Cross-builds alone do not establish runtime support.
- [ ] Verify deployment isolation, TLS and management access, and upgrade/rollback against an actual container stack. Leave the release marked preview if these are not verified.
- [ ] Verify each advertised integration. List manual and native support separately; name current blockers.
- [ ] Check all links (repository, quick start, private security contact, and optional funding), and get maintainer approval before tagging, publishing, scheduling Product Hunt, or enabling funding.
