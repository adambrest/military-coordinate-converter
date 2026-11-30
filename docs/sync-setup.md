# Two-machine setup: GitHub as the truth, iCloud for tooling

To do when the Mac and the Windows PC are both available. Nothing here has been done yet (written 2026-11-30).

## Why

This project is a git repository inside iCloud Drive (`iCloudDrive/Projects/SAF Coordinate Conversion Tool`). iCloud syncs `.git` file by file, and git does not tolerate that. On 2026-11-30 alone, iCloud:

- renamed `.git/index` to `index 2` and `refs/heads/main` to `main 2`, so git saw no commits;
- left git object files as online-only placeholders that git could not read (`mmap failed: Invalid argument`);
- split edited project files into `name 2.ext` copies and deleted the originals, including `index.html` and the test files;
- had already left 13 `FETCH_HEAD` copies in `.git`, dating back to September.

macOS lets you exclude a folder from iCloud by adding `.nosync` to its name. iCloud for Windows does not appear to honor that, so there is no reliable way to keep `.git` in iCloud on both machines.

## The goal

- **GitHub is the only source of truth** (`adambrest/military-coordinate-converter`).
- Either machine can be used at any time.
- Claude/Codex add-ons and instructions (`Projects/CLAUDE.md` and the like) are shared between the machines and apply to every VS Code session.

## Target layout

| What | Where | Synced by |
|---|---|---|
| Project code + `.git` | `~/Code/<project>` on Mac, `C:\Users\admin\Code\<project>` on Windows | GitHub (push / pull) |
| Shared instructions and add-ons | `iCloudDrive/Projects/` (`CLAUDE.md`, `.claude/`, Codex config) | iCloud |
| Links from code to tooling | `~/Code/CLAUDE.md` (and add-on folders) linking to the iCloud copies | not synced; made once per machine |

Claude Code reads `CLAUDE.md` from parent folders, so a link at `Code/CLAUDE.md` applies the shared instructions to every clone under `Code`, as `Projects/CLAUDE.md` does today. The links live outside iCloud, so iCloud never syncs them.

## Steps

### 1. On either machine first: make sure GitHub has everything

1. In the current iCloud copy, run `git status`. Commit and push anything that should be kept.
2. Anything deliberately left out of git (for example `docs/roadmap 2.md`, an old iCloud copy of the deleted `docs/roadmap.md` with notes that were never committed) should be either committed or moved to `Projects/` as tooling.

### 2. Windows

```powershell
mkdir C:\Users\admin\Code
cd C:\Users\admin\Code
git clone https://github.com/adambrest/military-coordinate-converter.git "SAF Coordinate Conversion Tool"
cd "SAF Coordinate Conversion Tool"
npm install
npx playwright install chromium webkit
git config core.longpaths true
# Shared instructions: a symbolic link (needs Developer Mode or an admin shell)
New-Item -ItemType SymbolicLink -Path C:\Users\admin\Code\CLAUDE.md -Target "C:\Users\admin\iCloudDrive\Projects\CLAUDE.md"
```

Then compare the new clone with the iCloud copy (`git status` in the clone should be clean, and a folder diff should show only `node_modules`, `.git` and untracked files). Only after that, open the clone in VS Code instead of the iCloud folder.

### 3. Mac

```sh
mkdir -p ~/Code && cd ~/Code
git clone https://github.com/adambrest/military-coordinate-converter.git "SAF Coordinate Conversion Tool"
cd "SAF Coordinate Conversion Tool" && npm install && npx playwright install chromium webkit
ln -s "$HOME/Library/Mobile Documents/com~apple~CloudDocs/Projects/CLAUDE.md" ~/Code/CLAUDE.md
```

Repeat the `ln -s` (or `New-Item -ItemType SymbolicLink` on Windows) for any other shared add-on folders kept in `Projects/`.

### 4. Daily use

- Starting on a machine: `git pull`.
- Finishing on a machine: commit and `git push`. Unpushed work is not visible on the other machine; that is intended, since GitHub is the truth.
- Optional: a small `sync` script per machine (`sync.ps1` on Windows, `sync.sh` on Mac) that pulls, then warns about uncommitted or unpushed work. Ask Claude to write it when setting this up.

### 5. Retire the iCloud copy

Once both clones are working, move the project out of `iCloudDrive/Projects/` (keep a zip for a while). Leave `Projects/` holding only the shared tooling.

## Until then

The iCloud copy still works with care. The project's `CLAUDE.md` lists the checks:

- look for `* 2.*` copies after editing and before committing;
- restore an original that iCloud replaced with a numbered copy;
- if git reports no commits or `mmap failed`, look for renamed files in `.git` (`index 2`, `refs/heads/main 2`) and online-only object files. Reading an online-only file once (`cat file > /dev/null`) makes iCloud download it.
