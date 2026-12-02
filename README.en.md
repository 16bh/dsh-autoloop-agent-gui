# dsh-autoloop-agent-gui

[中文](README.md) · **English**

**A pixel office that shows what [agent-autoloop](https://github.com/KKKKhazix/agent-autoloop) agents are doing.** Who is running, who is queued, who is stuck on a card waiting for an answer — one glance at the room. Click a character to read its runs and the timeline of the current one; running jobs can be stopped from the panel.

![Pixel office with agent detail](screenshots/office.png)

> This is the DeepSeek Harness front end for [**KKKKhazix/agent-autoloop**](https://github.com/KKKKhazix/agent-autoloop). That project deliberately ships **without a dashboard**: it pushes a card to Feishu, DingTalk, WeCom, Slack, Discord or a desktop notification when it needs a decision, and you run one CLI command to see overall progress. This plugin fills that gap with a visual panel — it changes nothing about how agent-autoloop works, it just adds another view of the same state.

## Why

Once automation is running, its state is scattered: how many jobs are in flight, which one has been queued for half an hour, which agent asked that question. Answering those means paging through the hub API, logs and a handful of sessions.

This panel compresses the hub state into a top-down room. Every agent is a character standing near its desk, with a bubble for its state (running ⌨, queued …, waiting ?, offline ×) and a number when it runs several jobs at once. The list on the right is the same data — both routes select the same agent.

## Features

- **Two ways in**: click a character in the room or a row in the list. The first four agents sit at desks, five to nineteen stand around the room, more than that lay out on a grid with horizontal scrolling.
- **States at a glance**: running, queued, waiting for an answer, idle, retrying, unknown, stopping, offline, rate limited. An agent holding a pending question gets a `?` bubble; the card expands to its full text.
- **Handle cards**: select “处理” on a question to reply with a choice, text, or both. Mark notices handled directly on the card and add a note there if needed.
- **Two lists in the sidebar**: agents by default, switchable to rules, where each rule shows its name, owning agent, trigger (a schedule or event types) and next run time. Paused rules stay hidden there too.
- **Five numbers on top**: running / waiting / queued / unknown / done today. Each one opens the matching list — cards for waiting, runs for the rest. "Done today" pages back through the hub history to collect the whole day, with every entry opened by default and collapsible from its title.
- **Runs and timeline**: when an agent runs several jobs at once, a switcher appears in the detail panel. The timeline strings one run together from "queued", "claimed by the runner", "execution started" through "session updated".
- **Stop a run**: shown only while something is running. Confirming submits a stop request for exactly the runs listed in the dialog — the schedule stays as it is — and reports each one as requested, skipped or unconfirmed.
- **Auto refresh**: every 20 seconds, plus a manual refresh button. On failure the last good snapshot stays on screen with the reason attached instead of blanking out.
- **Paused rules are hidden**: a paused rule takes its runs and cards with it; an agent whose rules are all paused disappears from the room and the list, and comes back on the next refresh.
- **Nameplates can be turned off**: the gear in the corner toggles character nameplates; the choice is stored per client.

![Pending card and run detail](screenshots/waiting-card.png)

## Requirements

First, a machine running **agent-autoloop** — once installed, its hub listens on `127.0.0.1:3350`. The panel reads status and submits actions through the local hub:

- The hub URL and owner key come from `~/.agent-autoloop/config.json` (`url` and `owner`). `AGENT_AUTOLOOP_HOME` points at a different config directory.
- Loopback only: `http://127.0.0.1:3350` by default, `localhost` and `[::1]` accepted. Addresses with credentials, a query string or a hash are rejected.
- The key is used on the host side only; the browser never sees it.
- DSH 0.2.2-rc.5 or newer.

## How it works

Two halves:

- **Host** (`index.js`) registers five routes reachable only from the local UI and asks the hub with the configured owner key, trimming each response to the fields the panel needs: `/api/autoloop-agent-gui/state`, `timeline?id=`, `completed`, `stop` and `answer` (POST). Runs and cards of paused rules are filtered out, and a stop request is re-checked against "still claimed by this agent" before it is forwarded.
- **Client** (`client.js`) registers into the `sidebar.panellist` and `main` slots as a shadow-DOM custom element. The room background and character sprites are compiled into the bundle, so the panel makes no external requests.

The timeline comes from the hub's `/v1/runs/:id/why`; the plugin turns the state changes in it into one line per event.

## Install

### From source

```bash
dsh plugin --profile desktop add link:/path/to/dsh-autoloop-agent-gui
```

The host half takes effect right away; reload the UI (`⌘R`) or restart DSH and the entry shows up in the sidebar.

### From the plugin market

Once listed on **dsh-market**, install it from *Plugins → Plugin market* inside DSH.

## Building from source

The repository ships a ready-to-use `client.js`. Rebuild only when you change `src/`:

```bash
npm run build:client
```

It reads `src/assets.json` (image payloads, committed) and the js/css/html in `src/`, then replaces placeholders to produce `client.js`. `assets.json` itself is generated by `scripts/build-assets.py` (Python 3 + Pillow) and only needs re-running when the artwork changes.

## Limitations

- Local hub only; there is no remote mode.
- "Stop" submits a request — the runner's confirmation is the source of truth.
- If the hub recorded no events for a run, the timeline is empty.
- The UI is in Chinese, and times are always displayed in Asia/Shanghai.

## Credits

- The plugin uses the public Agent AutoLoop Hub HTTP API to read status and run timelines and to request that a run stop. [Agent AutoLoop](https://github.com/KKKKhazix/agent-autoloop)
- The plugin runs on DeepSeek Harness and uses its plugin loader and UI slots. [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
- Minggnim-jpg's plugin served as a reference for integrating the panel into the DSH sidebar and connecting to the Hub from the host. [dsh-autoloop](https://github.com/Minggnim-jpg/dsh-autoloop)
- Star Office UI inspired the pixel office as a way to display agent status. [Star Office UI](https://github.com/ringhyacinth/Star-Office-UI)
- Pixel Agents inspired the use of character animations and speech bubbles to signal agent activity. [Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents)

The office background and character sprites in this repository were generated with AI specifically for this project; the released package contains no artwork from any of the projects above. Star Office UI is MIT for its code, but its [art assets are non-commercial](https://github.com/ringhyacinth/Star-Office-UI#-美术资产与开源许可), so none of them are reused here.

## License

MIT
