# Dev Environment & Claude Code Guide

> Written for: a developer new to Claude Code (with Copilot CLI experience), setting up a fresh machine, who will **review** everything but not write code.

---

## 1. The big picture: two ways to work with me

|                      | **Cloud sessions** (what we're using right now)                           | **Local sessions** (Claude Code on your computer)                             |
| -------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Where code runs      | A temporary Linux container in the cloud                                  | Your machine                                                                  |
| Access to your files | None, unless you share a folder through Remote Control (see §4)           | The folder you launch in, plus any folders you add                            |
| Where work ends up   | A **GitHub repo**: I push branches and you review PRs                     | Directly in your local folders                                                |
| Good for             | Long tasks, working from your phone or browser, nothing installed locally | Running the app on your machine, local files outside the repo, fast iteration |
| Container lifetime   | Ephemeral: anything not pushed to GitHub is lost                          | Persistent                                                                    |

**Recommendation:** use both. GitHub is the source of truth.

- **Cloud sessions** for building features: I write code, run tests and Playwright screenshots, and push a branch. You review on GitHub.
- **Local Claude Code** (or Remote Control) when you want to run things on your machine, work with private files (like the show screenshots), or try the app on your own phone over Wi-Fi.

---

## 2a. Your setup: Windows + Claude Desktop (checklist)

- [ ] Git for Windows, `gh` (`winget install GitHub.cli`), then `gh auth login`
- [ ] Node LTS via fnm (`winget install Schniz.fnm`, then `fnm install --lts`; add `fnm env --use-on-cd | Out-String | Invoke-Expression` to your PowerShell profile), then `corepack enable`
- [ ] VS Code + "Claude Code" extension
- [ ] Line endings: `git config --global core.autocrlf false`. The repo will ship a `.gitattributes` forcing LF, so Windows and the Linux CI/cloud containers agree.
- [ ] Folders: `C:\Users\<you>\dev\<game>` (repo) and `C:\Users\<you>\dev\<game>-workspace` (private files). Avoid OneDrive-synced folders (Desktop/Documents often are) for repos, because sync and `node_modules` fight.
- [ ] Native Windows is fine for this stack; WSL is **not** required.
- [ ] Share folders with cloud sessions: Claude Desktop → **Settings → Claude Code → Remote Control** → add the workspace folder (and/or repo folder).
- [ ] Local sessions: in Claude Desktop's Code tab, pick the repo folder as the working folder.

## 2. Basic machine setup

Which OS are you on? These steps cover **macOS** and **Windows**. I'll tailor them once you tell me.

### 2.1 Core tools

| Tool                                      | Why                                             | macOS                                                       | Windows                                                                    |
| ----------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Git**                                   | Version control                                 | `xcode-select --install` (or Homebrew `brew install git`)   | Install **Git for Windows** (git-scm.com). Claude Code on Windows needs it |
| **Homebrew** (mac) / **winget** (Windows) | Package manager                                 | brew.sh                                                     | Built into Windows 10/11                                                   |
| **GitHub CLI `gh`**                       | Auth, PR review from the terminal               | `brew install gh`                                           | `winget install GitHub.cli`                                                |
| **Node.js LTS** via a version manager     | Our stack is TypeScript/Node                    | `brew install fnm` then `fnm install --lts`                 | `winget install Schniz.fnm` then `fnm install --lts`                       |
| **pnpm**                                  | Package manager for the monorepo                | `corepack enable` (ships with Node)                         | same                                                                       |
| **VS Code**                               | Reviewing diffs, plus the Claude Code extension | `brew install --cask visual-studio-code`                    | `winget install Microsoft.VisualStudioCode`                                |
| **Chrome**                                | Testing the app, dev tools                      | —                                                           | —                                                                          |
| **A good terminal**                       | —                                               | iTerm2 or Ghostty (optional; the built-in Terminal is fine) | Windows Terminal (default on Windows 11)                                   |

Then log in to GitHub:

```bash
gh auth login
```
```bash
git config --global user.name "Your Name"
```
```bash
git config --global user.email "you@example.com"
```

Cloudflare's `wrangler` CLI (if we pick Durable Objects) gets installed as a project dependency later. Nothing to do now.

### 2.2 Install Claude Code

macOS / Linux / WSL:

```bash
curl -fsSL https://claude.ai/install.sh | bash
```
Windows (PowerShell):

```bash
irm https://claude.ai/install.ps1 | iex
```
Then run `claude` in any folder and sign in with your Claude account. Options:

- **Claude Desktop app** (Mac/Windows): includes Claude Code, and is the easiest way to manage Remote Control folders (§4).
- **VS Code extension "Claude Code":** shows my proposed edits as **native VS Code diffs**. Best review experience for you.

Check against the official docs if anything here has changed: https://code.claude.com/docs

---

## 3. Recommended folder layout

```
~/dev/
├── <game-name>/              ← the git repo (public eventually)
│   ├── apps/web/             ← React client
│   ├── apps/server/          ← room server
│   ├── packages/shared/      ← shared types (protocol, game state)
│   ├── docs/                 ← architecture docs, ADRs (versioned, public-safe)
│   ├── CLAUDE.md             ← instructions I read every session
│   └── .claude/settings.json ← shared permission rules for me
│
└── <game-name>-workspace/    ← NOT a repo (or a private one)
    ├── reference-ui/         ← show screenshots (copyrighted, never public)
    ├── legal/                ← legal notes, name clearance
    ├── design/               ← mockups, exported assets
    ├── playtests/            ← notes from game nights
    └── builds/               ← local build outputs, APKs, etc.
```

**Why two folders:** the repo stays clean and safe to make public. Screenshots, legal notes and personal planning live next to it, still reachable by me but never accidentally committed.

Planning docs live in `docs/` in this repo. Legal notes and the show screenshots (`reference-ui/`) live only in the private workspace (`C:\Source\Claude Code Projects\Ratfish Idea`).

---

## 4. Giving me access to specific folders

### Option A: run Claude Code locally (simplest)

```bash
cd ~/dev/<game-name>
```
```bash
claude --add-dir ~/dev/<game-name>-workspace
```

- I can read and write the launch folder plus any `--add-dir` folders, and **nothing else** (unless you approve it).
- Add a folder mid-session with `/add-dir <path>`.
- To make the workspace folder a permanent part of the project, add it to `.claude/settings.json`:

  ```json
  { "permissions": { "additionalDirectories": ["../<game-name>-workspace"] } }
  ```

### Option B: Remote Control (lets cloud/app sessions use a local folder)

- **Desktop app:** Settings → Claude Code → Remote Control → choose the folders to share.
- **Or terminal:** run `claude remote-control` inside the folder. It then shows up in the Claude app.
- A cloud session like this one can then ask to attach to that folder; you approve each attach. (Right now I see **no shared folders** on your account, which is expected.)
- Note: the home folder itself, hidden dot-folders directly under it, and `~/Library` can't be shared, so use something like `~/dev/...`.

---

## 5. Getting the most out of Claude Code (vs. Copilot CLI)

### Essentials

| Thing                                                         | What it does                                                                                                                                                                                                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`CLAUDE.md`**                                               | Project instructions I load every session: stack, commands, conventions, "never do X." I'll create one in the repo. `/init` generates a starter; `/memory` edits it.                                                                          |
| **Permission modes** (Shift+Tab locally; dropdown in the app) | **Plan** = I investigate and propose a plan, with no edits until you approve. **Accept edits** = file edits without prompts. **Auto** = most actions without prompts. **For you as reviewer: use Plan mode for any architecture-level task.** |
| **Allow rules** in `.claude/settings.json`                    | Pre-approve safe commands (`pnpm test`, `pnpm lint`, `git status`) so you're not clicking "yes" constantly. Committed to the repo, so cloud sessions get them too.                                                                            |
| **Esc** / **Esc Esc**                                         | Interrupt me / jump back to an earlier message to rewind and redirect                                                                                                                                                                         |
| **`/rewind`**                                                 | Restore code and conversation to a checkpoint                                                                                                                                                                                                 |
| **`/clear`** and **`/compact`**                               | Fresh context between unrelated tasks / summarize a long session                                                                                                                                                                              |
| **`@path/to/file`**                                           | Point me at specific files                                                                                                                                                                                                                    |
| **Paste images**                                              | Screenshots straight into the prompt, as you just did. Great for UI feedback                                                                                                                                                                  |
| **`claude --continue`** / **`--resume`**                      | Pick up the last session / choose one from a list                                                                                                                                                                                             |

### Review-focused workflow (my suggestion for you)

1. **One feature = one branch = one PR.** I push to `claude/<feature>` branches. Tell me once if you want me to open PRs automatically (I don't by default).
2. **Plan first:** ask for an ADR or plan in Plan mode → you approve or edit → I implement.
3. **Built-in review commands:** `/code-review` (bug hunting), `/security-review`, `/simplify`. Run them on my own diffs before you review, too.
4. **CI on GitHub Actions:** typecheck, lint, unit tests, Playwright e2e on every PR. I'll set it up in Milestone 1.
5. **Screenshots in PRs:** I can capture Playwright screenshots of UI changes so you can review visuals without running anything.
6. **Optional:** install the Claude GitHub App (`/install-github-app` locally) so you can comment `@claude fix this` directly on PR lines.

### Power features worth learning later

- **Custom commands/skills** (`.claude/skills/`): e.g. a `/playtest-build` that builds, deploys a preview and posts the link.
- **Hooks:** e.g. auto-run Prettier after every edit I make (configured in settings, so it's guaranteed, not left to me).
- **Subagents / parallel sessions:** several cloud sessions on different features at once, each on its own branch.
- **Status line** (`/statusline`): show branch, model, and context usage in your terminal.

---

## 6. Next concrete steps

1. Tell me your **OS** (and whether you want the Desktop app, the VS Code extension, or both).
2. Install the core tools (§2) and log in to `gh`.
3. **Create an empty GitHub repo** for the game (private for now). Then either connect it to Claude at https://claude.ai/connect-github (install the Claude GitHub App on that repo) and start a new cloud session with the repo selected, or just give me the `owner/repo` name here and I'll try attaching it.
4. Put `legal-notes.md` and `reference-ui/` in the private workspace folder (from `plan.zip`).
5. I start **Milestone 1**: monorepo scaffold, `CLAUDE.md`, `.claude/settings.json`, CI, create/join room, lobby.
