<div align="center">

<img src="docs/images/banner.png" alt="Officecraft: the pixel-art office and kanban control room for Hermes Agent. An isometric office where agents work at the desks of their projects or rest in the common room." width="100%">

<br>

[![CI](https://github.com/KosmGit/hermes-officecraft/actions/workflows/ci.yml/badge.svg)](https://github.com/KosmGit/hermes-officecraft/actions/workflows/ci.yml) [![Version 0.3.3](https://img.shields.io/badge/version-0.3.3-f59e0b)](CHANGELOG.md) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) ![Hermes Agent ≥ 0.23](https://img.shields.io/badge/Hermes%20Agent-%E2%89%A5%200.23-7c3aed) ![Languages: EN · FR · ES](https://img.shields.io/badge/languages-EN%20%C2%B7%20FR%20%C2%B7%20ES-0ea5e9)

**[Quick start](#quick-start)** · **[Tour](#a-tour-of-the-office)** · **[States](#the-states-you-will-see)** · **[How it works](#how-it-works)** · **[Privacy](#privacy-and-safety)** · **[Development](#development)**

</div>

<br>

Officecraft draws your [Hermes Agent](https://github.com/NousResearch/hermes-agent) profiles as people in an isometric office, one island per kanban board. At a glance you see who is working, who went silent, who is queued behind a colleague, which cards are blocked and waiting for you, and whether the gateway, messaging and scheduled jobs are healthy. Then you act on it from the same page.

> [!NOTE]
> **Nothing is simulated.** Every desk, state and counter is read from your Hermes backend. An empty office is preferred to a fake one.

<p align="center">
  <img src="docs/images/scene-day.webp" alt="The Officecraft page: an isometric pixel-art office with agents at the desks of their projects and others resting in the common room, the projects in the bar below, and a side panel listing the cards that wait for a decision with the reason each bot gave." width="100%">
</p>

<table>
  <tr>
    <td align="center" width="25%"><b>🧭 Decide</b><br><sub>Blocked cards and approvals in one inbox</sub></td>
    <td align="center" width="25%"><b>🔗 Follow the chain</b><br><sub>Who waits for whom, up to the head</sub></td>
    <td align="center" width="25%"><b>🚀 Plan and recruit</b><br><sub>Campaigns of cards, new bots</sub></td>
    <td align="center" width="25%"><b>🏆 Play on real facts</b><br><sub>35 trophies from your own history</sub></td>
  </tr>
</table>

## Quick start

Requires Hermes Agent **0.23.0 or later, before 2.0.0**.

```bash
hermes plugins install https://github.com/KosmGit/hermes-officecraft --enable
hermes gateway restart
```

1. In the app, open **Capabilities → Plugins** and switch on the desktop half of Officecraft (desktop plugins ship off by default).
2. Open **Officecraft** in the sidebar.

<details>
<summary><b>Other ways to install, update or run it</b></summary>
<br>

| | |
|---|---|
| **From the app** | *Capabilities → Plugins → Install from Git*, paste the repository URL, then restart the gateway. |
| **In a browser** | Set `webapp.enabled: true` in your Hermes `config.yaml`, restart the gateway and run `hermes webapp`. |
| **Update** | `hermes plugins update hermes-officecraft`, then restart the gateway. |
| **Read-only mode** | Without the agent half (a remote backend where it is not installed, an older Hermes) the office still shows every agent with its state, and says what is missing. |

</details>

## A tour of the office

<table>
  <tr>
    <td width="44%" align="center"><img src="docs/images/decisions.webp" alt="The Decisions tab: cards grouped by project, each with the reason it is blocked, how many bots it holds back, and its Unblock and Comment buttons." width="320"></td>
    <td valign="middle">
      <h3>🧭 Decide from the office</h3>
      Blocked cards and approval requests land in one inbox, grouped by project, each with the reason its bot gave. A card that holds other bots back says how many.
      <br><br>
      Unblock, comment or answer without leaving the page.
    </td>
  </tr>
  <tr>
    <td valign="middle">
      <h3>🔗 See who waits for whom</h3>
      A bot whose card waits for a colleague's work is <b>queued</b>, not idle. Select it: the office follows the chain up to the card at its head, and tells you when that card is the one waiting for you.
    </td>
    <td width="56%"><img src="docs/images/scene-queue.webp" alt="A queued agent selected: its sheet says which colleague it waits for and who is at the head of the queue, and the scene outlines the agents upstream."></td>
  </tr>
  <tr>
    <td width="44%" align="center"><img src="docs/images/common-room.gif" alt="A short loop of the common room: resting agents play, read and drink coffee while others work at the desks of their projects."></td>
    <td valign="middle">
      <h3>🛋️ A common room that lives</h3>
      The desks never move. An agent at work sits on the island of its project; an agent that rests or waits in line goes to the common room, and its desk stays reserved until it is back.
      <br><br>
      There it plays, reads, eats or naps, and about every two minutes walks to another corner. Two windows show the same room at the same instant.
    </td>
  </tr>
  <tr>
    <td valign="middle">
      <h3>🚀 Plan a campaign</h3>
      Compose a graph of cards from a template or by hand, give each card its bot, preview the graph and create it in one write.
      <br><br>
      A guard card holds everything until you press <b>Launch</b>.
    </td>
    <td><img src="docs/images/campaign.webp" alt="The Campaign editor: an objective, cards with a bot each, and the previewed graph under its guard."></td>
  </tr>
  <tr>
    <td><img src="docs/images/recruit.webp" alt="The Recruit window: identity with a live character preview and the bot types, then the model and provider list."></td>
    <td valign="middle">
      <h3>🤝 Recruit a bot</h3>
      Name it, say what it takes and what it delivers, pick one of 22 bot types and a model. The character is drawn as you type, and joins the common room once Hermes has created the profile.
    </td>
  </tr>
  <tr>
    <td valign="middle">
      <h3>🌙 Night shift</h3>
      The office follows the clock and your theme. Select an agent to read its sheet: the card that waits for you, its running cards, its model and skills.
    </td>
    <td><img src="docs/images/scene-night.webp" alt="The office at night with an agent selected: the Team tab lists the card that waits for you, its running cards, model and skills."></td>
  </tr>
  <tr>
    <td><img src="docs/images/trophies.webp" alt="The trophy showcase: office level, trophies closest to unlocking, and shelves of pixel-art medals."></td>
    <td valign="middle">
      <h3>🏆 A game on real facts</h3>
      35 trophies, an office level and agent grades, all recomputed from your history: chains closed, reviews passed the first time, quiet nights without a blocked card.
      <br><br>
      One switch turns the game off.
    </td>
  </tr>
  <tr>
    <td valign="middle">
      <h3>📱 Narrow panes and touch</h3>
      Below the size where the room stays readable, the office becomes a list and the decisions get a bottom bar. Controls grow on a touch screen.
    </td>
    <td align="center"><img src="docs/images/mobile.webp" alt="The page in a narrow pane: the office as a list, and the Decisions view with its bottom bar." width="420"></td>
  </tr>
</table>

<sub>Screenshots use a made-up team and made-up projects. The screens themselves are the real ones.</sub>

### Also in the box

| | | |
|:-:|---|---|
| 🕰️ | **Replay & Resources** | Put the office back as it was last night; read the estimated cost, tokens, calls and quota as Hermes recorded them. |
| 🔔 | **Notifications** | Eight kinds of facts (decisions, silent agents, the gateway, scheduled jobs, campaigns, reviews, the LLM cap, trophies) on the messaging apps Hermes already serves, with quiet hours. Off by default. |
| ✨ | **LLM functions** | Ten optional helpers: draft a recruitment, propose a campaign graph, write a card's instructions, decorate the office… All off by default, capped per month, and a model never creates anything without your click. |
| 🌍 | **Three languages** | English, French and Spanish, with plurals, numbers and times written the way each language does. |
| 🎛️ | **Calm when you need it** | Reduced motion and a sober mode stop the walks and the animations; the game layer has its own switch. |
| 🎨 | **Your own sprites** | Replace the bot of any agent with PNG strips you draw, one per action, reloaded live. See [docs/SPRITES.md](docs/SPRITES.md). |

### Office views & zoom

Settings → Plugins → Officecraft → **Office view** chooses between *Top-down (floor plan)* (the default), *Large (isometric)* and *Compact (isometric)*. The **floor plan** looks at the building from above and fills the whole space of the page: it is laid out again for the shape of the window (wide, square or tall), with thick walls, windows on the outer walls and doors between the rooms. The boards' clusters of desks stand in an open plan, between a boss's office, the meeting room and the cafeteria on one side and the lounge, the reception and the service rooms on the other, with the library and the game room; the bots walk from room to room through the doors. A *Large* saved by an older version moves to the floor plan once; *Compact* is kept. *Compact* is the single room with its islands and its common room, exactly as it always was, and *Large (isometric)* is the bigger room described next. The large office keeps the islands and the common room where they are (the common room becomes the **Lounge** zone) and adds an open annex in front of them, with no inner walls or doors: **Cafeteria** (coffee bars, a fridge, laid tables), **Meeting room** (tables with chairs and a flip chart), **Library** (shelves, armchairs, bean bags) and **Game room** (foosball tables, a screen and its sofa). Each zone has a floor of its own and a label with the bots in it. There are always at least twice as many places as bots; resting bots are spread over the zones, go for visits by zone (the lounge at night, the cafeteria around noon, a zone of their own that changes every 20 minutes) and every place can be reached on foot from the islands. Bots keep using the same sprite actions (`sit`, `eat`, `read`, `foosball`, `console`, `coffee`, …), so sprite packs work unchanged.

The three views can be zoomed while the scene is drawn: **wheel** (round the cursor, in whole device pixels per art pixel, up to 6x), **drag** with the left button (after 4 px, so clicks stay clicks) or the middle one, **+ / - / 0** when the scene has focus, the **Fit** button in the scene's top right corner, or a double click on the floor. A zoomed scene never turns into the list. Without zoom the compact office falls to the list under 0.75 pixel per art pixel, as before; the large one, which is bigger, stays a scene down to 0.5. The zoom lives in memory only and is reset when you change the office size.

### Software factory ("Fábrica")

If you run an agent software factory on Hermes' kanban (gates the owner approves, alerts on a board called `factory`), Officecraft shows what it waits for you to decide and how its agents are doing. Nothing here is needed otherwise: with no factory found the page is exactly as before.

- **Decisions** gain two kinds of row: **Factory approval** (an unassigned `✋ <name> gate` card that is `ready`: its parents are done) and **Factory alert** (an unassigned `⚠` card on the board `factory`). A gate shows its board, its name, the card's own text and the latest comments. **Approve** moves it to Done; **Reject…** needs a reason, moves it to Blocked and records the reason where the factory's watcher reads it (the `reason` of the card's `blocked` event). Both are *Final* orders (confirmation, 6 s, journal). Only an unassigned gate in `ready` is accepted: a checkpoint, a work card or a gate still waiting for earlier cards is refused. **Got it** on an alert only hides it in Officecraft (a file in the plugin's data folder); the card is not touched.
- **Fábrica** tab (next to Journal, only when a factory is found): the scorecard per agent (done, runs, retries, failures, blocks, given up, strikes, median time, flags; sortable; a click selects the agent in the office) and four lists: *Went well* (done at the first try), *Went badly* (alerts, crashes, timeouts, given up, blocked), *Happens again* (the same failure twice or more in a week) and *Could not be done* (given up, blocked for over 24 h, rejected gates), with a filter by product. The figures are the factory's own `factory scorecard`, read directly from its files and boards (read-only, cached 60 s, never part of `/live`); the factory's CLI is not run and `factory alerts` is never called (it would mark the alerts as seen).
- **The owner's panel** in Decisions (only when a factory is found; `panel` in `/health` `reads`): what needs your decision (question, what each option does, feature list, phone and computer screenshots), what happened since yesterday, pause / resume per project, and saved ideas (saving one spends no work). It reads and writes through the factory's own CLI (`<factory>/.venv`, `factory decisions|digest|ideas|products`), which the installed factory must have. Every write is confirmed, journalled and read back; cancelling a product asks for a typed word.
- **Productos** page (its own sidebar entry; its data only when a factory is found, `products` in `/health` `reads`): what the factory has built, one card per product, with its last version, the result of its last test and the actions that can work: **Open** (inside the page, with a computer / tablet / phone screen) or in the browser, **Test it**, **Open as a program** (desktop products), **Close**, **View on GitHub** and, under « More options », free the space of the prepared copy. Everything goes through the factory's `factory showcase` commands (`GET /products`; `POST /products` with `{action, product}`, the slug checked against a fresh list), which run a copy: the product is never touched. A factory without those commands is told to update. The frame is an `<iframe>` only for `http://127.0.0.1:47100-47199/` addresses on another origin than the app's, with `allow-scripts allow-same-origin` so the product keeps its own browser storage.
- **Diseños** tab (next to Fábrica, only when a factory is found; `GET /designs`, announced in `/health` `reads` as `designs`): the designs the factory's design stage produces, to look at and approve without digging through folders. Pick a product (the one whose design gate waits for you comes first) and you get: the **design gate** at the top (**Approve design** and **Reject…** are the same `approve_gate` / `reject_gate` orders as in Decisions: confirmation, 6 s to cancel, a required reason; under the reason box a reminder that rejecting never cancels the project (that is « Cancel the product » under Decisions), and a chip that adds "Redesign for desktop (1280×800 window)"; when the gate is not ready the tab says where it is: in progress, approved, or rejected and waiting for the rework), the **mockups** (`design/mockups/<screen>-<mobile|desktop>.html`) as live previews with a Mobile / Desktop / All switch and a large view (zoom 50 / 75 / 100 %, previous / next), the gallery (`design/index.html`) and wireframes, the **assets** (SVG and PNG as pictures) and the **documents** (`docs/design/*.md` as plain text, `tokens.css` / `tokens.json` as a strip of colour swatches and font families). Platforms come from the product's `platforms` in the factory's state when it has them, else from the mockup file names.
  The files are the factory's bots' work, so they are treated as untrusted: a mockup is shown only inside an `<iframe sandbox="" srcdoc>` (no scripts, no same-origin, no forms, no popups, no click-through) whose document also carries a Content-Security-Policy that allows inline styles and `data:` pictures only (no network); an SVG only through `<img>`; Markdown as text, never as HTML. Hermes Desktop's own page sets no CSP that forbids `srcdoc` frames (it uses them itself for HTML previews). The agent half serves only `products/<slug>/design/**` and `products/<slug>/docs/design/**` of a product listed in the factory's `products` table: relative paths only, no `..`, drive, backslash or stream; every step of the path is resolved and a symbolic link or junction anywhere on it is refused; extensions `html htm svg png jpg webp md css json txt` only; at most 2 MB a file; file lists cached 5 s; nothing is ever written.
- **Where the factory is:** the environment variable `OFFICECRAFT_FACTORY_ROOT`, else `{"root": "<folder>"}` in `factory.json` in the plugin's data folder, else the folder `Fabrica de APPS` next to the Hermes root. A folder counts only when `state/factory.sqlite` is in it. No factory: `/health` does not announce the `factory` read and the tab is not drawn.

## The states you will see

States are read, never declared. When several apply, the strongest one wins:

| | State | What it means | Where the agent sits |
|:-:|---|---|---|
| <img src="docs/images/states/working.png" width="22" alt=""> | **Working** | A worker of the agent gave a sign of life in the last 2 minutes. A sign is added when another of its cards waits for you. | At its desk |
| <img src="docs/images/states/waiting.png" width="22" alt=""> | **Waiting for you** | One of the agent's cards is blocked: the decision is yours. | At its desk, a sign raised |
| <img src="docs/images/states/stale.png" width="22" alt=""> | **Silent** | A card is running but has given no sign of life for more than 5 minutes. | At its desk |
| <img src="docs/images/states/queued.png" width="22" alt=""> | **Queued** | A card of the agent waits for an unfinished card it depends on, and none of its own is running or blocked. | Common room |
| <img src="docs/images/states/active.png" width="22" alt=""> | **Recent session** | No card, but a chat session touched in the last 10 minutes. | At its desk |
| <img src="docs/images/states/idle.png" width="22" alt=""> | **Idle** | Nothing in progress. | Common room |

An agent that has never run or has no project also rests in the common room. The replay follows the same rule; the replay, reduced motion and sober mode show nobody walking.

## How it works

Officecraft has two halves, installed together by one command:

```mermaid
flowchart LR
  subgraph APP["Hermes Desktop or Webapp"]
    PAGE["<b>Officecraft page</b><br/>desktop/plugin.js"]
  end
  subgraph BACK["Your Hermes backend"]
    GW["Gateway<br/><i>authenticates</i>"]
    AGENT["<b>Agent half</b><br/>hermes_officecraft/"]
    KB[("Kanban boards")]
    PR[("Profiles, sessions,<br/>token usage")]
    OUT["Messaging · plugin LLM API<br/><i>only if you switch them on</i>"]
  end
  PAGE <-- "/api/plugins/hermes-officecraft/" --> GW
  GW --> AGENT
  AGENT -- "reads" --> KB
  AGENT -- "reads" --> PR
  AGENT -- "writes on your click" --> KB
  AGENT -.-> OUT
```

| Half | What it does |
|---|---|
| **Desktop** (`desktop/plugin.js`) | The page, in Hermes Desktop and the Hermes Webapp. Built from `src/` with esbuild; imports only the Hermes plugin SDK and React. |
| **Agent** (`hermes_officecraft/`) | Routes under `/api/plugins/hermes-officecraft/`: read-only views of the kanban, profiles and usage, the actions you send, notifications and the optional LLM functions. |

Every action that writes follows the same five rules:

> **1.** A risk class shown in words (*No risk*, *Reversible*, *Final*) → **2.** a confirmation that names the target → **3.** 6 seconds to cancel → **4.** one action at a time → **5.** the real state read back before anything is reported as done.

## Privacy and safety

- 👀 **Reads by default, writes only what you ask for.** Nothing runs in the background except the notifications and LLM functions you switched on.
- 📋 **Whitelisted fields only.** Shown: profile names, states, counters, timestamps, card and session titles, and the reason a bot gave when it blocked a card (cleaned, at most 280 characters). Never read or shown: card bodies, comments, message contents, file paths, keys, the `SOUL.md` of an existing bot.
- 🧱 **A blocking reason stays on the page.** A bot wrote it, so it is drawn as plain text and never put in a notification, the audit log or a prompt.
- ✅ **You see what you approve.** Before you allow an approval request from the office, the confirmation shows the command exactly as Hermes provides it (already redacted). A command too long to be shown whole can only be refused; a tall one must be scrolled to its end before you can confirm. It is shown, never stored.
- 🧾 **Every action is logged** in an `audit.jsonl` readable by you only, in the data folder Hermes gives the plugin. It holds names and codes: never a comment's text, a title or a command.
- 💸 **LLM functions are opt-in**, each with its own switch. The settings list exactly which fields each one sends to the model. A monthly cap ($1 and 300 calls by default) is checked before every call, and a call that fails on a priced model still counts at its worst cost. What a model receives is marked as untrusted data, and a link in its answer is refused.
- 📵 **No telemetry, no network call of its own.** The plugin talks to your Hermes backend and to nothing else.

<details>
<summary><b>What the plugin touches, in full</b></summary>
<br>

| | |
|---|---|
| **Reads, outside its own folder** | The kanban boards (cards, links, runs, events), the list of profiles and the headers of their skills, session metadata and token usage in each profile's `state.db`, the gateway status and the scheduled jobs. All read-only. |
| **Writes, only on your action** | Kanban cards through Hermes (unblock, comment, create the cards of a campaign, launch or cancel it), a new profile when you recruit a bot, your answer to an approval request. |
| **Writes, in its own data folder** | `audit.jsonl`, the notifier's state, the LLM spending counter. Page settings stay in the browser's local storage. |
| **Sends** | Notifications through Hermes' own messaging, to the recipients you picked. Off until you choose one. |
| **Calls a model** | Only for the LLM functions you switched on, through Hermes' plugin LLM API, with the model set in Hermes (or the one you pick, if you grant the plugin that permission). |
| **Hooks** | `on_kanban_dispatch_tick` (notifications without the page open), `pre_approval_request`, `post_approval_response`. |
| **Never** | Shell commands, credentials or `.env` files, third-party services, self-update. |

Hermes has no public API yet for some of these reads (kanban history, sessions, usage), so the agent half imports a few internal Hermes modules. `hermes plugins validate` reports them as a warning; a Hermes release can break them, and the plugin then says which data is missing rather than inventing it.

</details>

Found a vulnerability? See [SECURITY.md](.github/SECURITY.md).

## Development

```bash
npm ci --prefix dev --ignore-scripts   # esbuild, the only dev dependency
npm --prefix dev run build             # src/ -> desktop/plugin.js (committed)
npm --prefix dev run verify            # bundle up to date, allowed imports, node tests

python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/pytest -q tests/python
```

| Path | Role |
|---|---|
| `src/` | Desktop sources. `src/core/` and `src/scene/` are pure logic, tested under `node --test`; `src/ui/` holds the React views. |
| `desktop/plugin.js` | Generated bundle loaded by Hermes. Never edit by hand. |
| `hermes_officecraft/` | Agent half (FastAPI routes, kanban reads, actions, notifier, LLM functions). |
| `dashboard/` | How Hermes mounts the agent half's routes. |
| `plugin.yaml`, `__init__.py` | Plugin manifest and entry point. |
| `dev/`, `tests/` | Build tooling and test suites. |
| `docs/images/` | The pictures of this page (made-up data only). |
| `tools/` | `sprite_template.py`, the starting point of a [custom sprite pack](docs/SPRITES.md). |

What changed in each version: [CHANGELOG.md](CHANGELOG.md). Contributions are welcome: see [CONTRIBUTING.md](.github/CONTRIBUTING.md).

## License

[MIT](LICENSE)
