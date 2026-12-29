![BranchKite for Codex · Git branches, history and worktrees](docs/media/branchkite-for-codex.svg)

<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong>　 |　 <a href="docs/installation.md">Setup</a> · <a href="docs/guide.zh-CN.md">Chinese manual</a> · <a href="CONTRIBUTING.md">Contributing</a> · <a href="LICENSE">MIT</a></p>

**BranchKite for Codex** puts Git branches, history, and worktrees beside your Codex conversation. Inspect a change while you work, choose the lines to commit, or compare two worktrees before combining parallel tasks.

**Windows · English and Simplified Chinese**　An independent project formerly called GitToolBox. It is unaffiliated with OpenAI, JetBrains, or the similarly named third-party plugin for JetBrains IDEs.

![Open history, inspect a file diff, select a change and preview a commit in a sample repository](docs/media/tour-en.gif)

*The recording uses the offline demo. A single click browses a branch. A double click opens a checkout confirmation.*

## Get started

**[Download the Windows package](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest/download/BranchKiteForCodex-windows.zip)** · **[Download the offline demo](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest/download/BranchKiteForCodex-demo.html)** · [Latest release notes](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest)

To verify a download, run `Get-FileHash` in PowerShell and compare the SHA-256 value with the entry for that file in [SHA256SUMS.txt](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest/download/SHA256SUMS.txt).

**Language.** Open **Settings → Display language** to choose **Follow Codex** (default), **简体中文** or **English**. A change takes effect immediately and is saved locally. If the host locale is unavailable or unsupported, the panel checks the browser locale, then falls back to English. Commit messages, paths and your drafts keep their original text.

**Try the offline demo.** Open [`BranchKiteForCodex-demo.html`](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest/download/BranchKiteForCodex-demo.html) in your browser, or extract the Windows package and open `BranchKiteForCodex.html` next to `Install.cmd`. The demo uses sample data and simulates commits, collaboration and AI responses. It cannot modify your repository. To build the demo from source, see [Contributing](CONTRIBUTING.md).

**Install the plugin.** You'll need Node.js 22.13+, Git 2.38+, the Codex CLI, and Codex Desktop with support for MCP Apps in the side panel.

1. Extract the entire Windows bundle or source archive to a permanent folder. Keep both `.agents` and `plugins`.
2. Run `Install.cmd`. The installer checks the bundled UI and the local cache. No npm dependencies are required. Reopen the panel after an upgrade.
3. Open a trusted local Git project in Codex. Click **＋** in the right panel, then choose **BranchKite for Codex** on the new tab. Check the repository and branch in the upper left before making changes.

If a new conversation has no directory yet, the Windows Store build can match the selected sidebar project to the project name on the home screen. Keep both visible. If names or roots are ambiguous, verify the directory manually. See [installation and troubleshooting](docs/installation.md).

> [!IMPORTANT]
> By default the panel fetches from configured remotes when first shown and every five minutes while visible and idle. Disable automatic fetch in settings. Fetch updates remote-tracking refs without merging. Use the standalone demo for an offline walkthrough.

**New in 1.4.7** · Untracked filenames are red, modified files are blue and additions are green. Hover to see the full path and status. Click the version beside the project name to review and download an update. [Upgrade guide](docs/installation.md)

**Branch updates** · Choose **… → Update** on a local branch. The current branch fast-forwards from its upstream or opens a pull preview if histories diverge. For another local branch, review and confirm the fast-forward without switching your working tree. To switch first, choose **Check out and update**.

**Pull and merge** · Use ↓ for a fast-forward from the current upstream or the adjacent chevron to preview. If histories diverge, choose merge or rebase. Git handles non-conflicting changes. Smart merge is selected by default at confirmation. Only text conflicts send relative paths, conflicting blocks and nearby code to Codex. This can use quota. Review the draft before saving, or merge manually if the request fails.

**Plugin updates** · By default the visible, idle panel checks GitHub for a stable release once a day. Click the new version beside the project name to compare versions and download the update. After verification, choose **Confirm install on exit** to schedule it. You can cancel before installation. Settings or Tasks → Versions lets you choose manual checks, notifications, automatic downloads or automatic installation on exit for all projects. A temporary helper waits for the last plugin service to exit and checks the files again before installing. Allow a few seconds after closing Codex before reopening it.

## Three workflows

In the branch history pane or the log, choose **Me** to filter by the repository’s configured Git email. Type a name or email to search, or select multiple authors. Drag a divider to resize a pane and double-click it to reset. [Git feature coverage and limitations (Chinese)](docs/git-coverage.md)

| Goal | Steps |
| --- | --- |
| Inspect another branch | Select a branch in **Branches**. Browse commits and files in **Log**. Choose **Compare** to compare with the current HEAD. |
| Commit part of a change | In **Commit**, select files or individual hunks and lines in ordinary unstaged text. Use **Staged only** to commit the index version when a file has both staged and unstaged edits. |
| Work on parallel tasks | Create a separate worktree in **Tasks**, then open a conversation there. Return to the target worktree to check overlapping edits and preview a merge. |

### Follow a change through history

![Dark theme with a branch filter, commit graph, and file details](docs/media/history-en.png)

Filter by branch, author, date, or path. Compare commits, inspect line authorship, or trace a file through history. The remote tree shows locally fetched refs. Use the cloud button to query the server.

### Find the conversation for a worktree

![Worktree details, related conversations, and uncommitted files](docs/media/worktrees-en.png)

Check which conversations share a worktree, save local snapshots, and preview a restore. Snapshots and recovery points live in Git refs. Keep separate backups of important files.

### Draft a commit message

In **Commit**, select the changes to include and choose **Generate message** beside **Amend last commit**. Review the diff before confirming. By default the local Codex CLI is asked to write in the panel language. You can request Chinese or English for a single draft. Edit the result or choose **Restore draft**. Committing and pushing require separate confirmation.

## Connections and data

- Local operations use Node.js and your system Git. Repository hooks, filters, and credential helpers may run. Open only repositories you trust.
- Connect a GitHub or GitLab project to work with pull requests, merge requests, issues, reviews, and pipelines. AI drafts and reviews call the local Codex CLI after confirmation and can consume account quota.
- The plugin ID is `branchkite-codex@branchkite-local` and the bundled skill is `$branchkite-codex:branchkite-codex`. Versions through 1.4.1 cannot recognize the new download names. Once your tasks finish, exit Codex, extract `BranchKiteForCodex-windows.zip` and run `Install.cmd` once to restore update checks.

[Release notes](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest) · [Reporting and privacy](SECURITY.md) · [Third-party licenses](plugins/gittoolbox/THIRD-PARTY-NOTICES.txt)

BranchKite for Codex is licensed under the [MIT License](LICENSE).
