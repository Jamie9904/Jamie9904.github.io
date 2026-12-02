#!/usr/bin/env python3
"""PreToolUse hook for Bash commands in the LPN Pallet Log repo.

- git commit: blocks when app files changed but the cache name in sw.js did not.
- git commit on main: blocks changes to docs/ (the documentation lives only on the docs branch).
- git merge of the docs branch into main, or pushing docs to main: blocked.
- git push (except pushes of the docs branch): runs the automatic checks first and
  blocks the push if any fail.

Exit code 2 blocks the tool call and shows stderr to Claude.
"""
import json, os, re, shlex, subprocess, sys

APP = re.compile(r"^(index\.html|styles\.css|boot\.js|core\.js|qr\.js|scan\.js|export\.js|compare\.js|panels\.js|manifest\.webmanifest|icon-192\.png|icon-512\.png|apple-touch-icon\.png|fonts/.+)$")

def run(args, cwd, timeout=60):
    return subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=timeout)

def repo_for(cmd, cwd):
    m = re.search(r"git\s+-C\s+(\"[^\"]+\"|'[^']+'|\S+)", cmd)
    path = os.path.expandvars(os.path.expanduser(m.group(1).strip("'\""))) if m else cwd
    m2 = re.match(r"\s*cd\s+(\"[^\"]+\"|'[^']+'|\S+)", cmd)
    if not m and m2:
        path = os.path.expandvars(os.path.expanduser(m2.group(1).strip("'\"")))
    try:
        top = run(["git", "rev-parse", "--show-toplevel"], path).stdout.strip()
    except Exception:
        return None
    if top and os.path.isfile(os.path.join(top, "sw.js")) and os.path.isfile(os.path.join(top, "tests", "run.js")):
        try:
            if "lpn-log-v" in open(os.path.join(top, "sw.js"), encoding="utf8").read():
                return top
        except Exception:
            pass
    return None

def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0
    cmd = (data.get("tool_input") or {}).get("command", "") or ""
    cwd = data.get("cwd") or os.getcwd()
    # Only real git subcommands count, so "git stash push", "echo push" or a script that mentions
    # commit or push in its text don't trigger the checks. git can be written as a path (/usr/bin/git),
    # inside quotes (sh -c "git push"), and with options before the command (-C dir, -c key=value,
    # --no-pager, --git-dir=...). A quote only counts straight after "-c", so searching for the text
    # "git push" (grep "git push" .) doesn't set the checks off.
    GIT = (r"(?:^|[;&|(`]\s*|\s|-c\s+[\"']|/)git"
           r"(?:\s+(?:-[Cc]\s+(?:\"[^\"]+\"|'[^']+'|\S+)|--(?:git-dir|work-tree|namespace)\s+\S+|--[\w-]+(?:=\S+)?))*\s+")
    is_commit = re.search(GIT + r"commit\b", cmd)
    is_push = re.search(GIT + r"push\b", cmd)
    is_merge = re.search(GIT + r"merge\b[^;&|\n]*\bdocs\b", cmd)
    # New branches: "checkout -b/-B", "switch -c/-C", or "branch <name>" (not listing, deleting or setting upstream).
    is_newbranch = re.search(GIT + r"(?:checkout\s+-[bB]\b|switch\s+(?:-[cC]\b|--create\b)|branch\s+(?!-)[\w./-]+)", cmd)
    if not (is_commit or is_push or is_merge or is_newbranch):
        return 0
    top = repo_for(cmd, cwd)
    if not top:
        return 0
    branch = run(["git", "rev-parse", "--abbrev-ref", "HEAD"], top).stdout.strip()

    # One working branch: every change is committed on "updates" (the docs on "docs"), and main only ever moves
    # by fast-forwarding to updates when the user says push it.
    has_updates = run(["git", "rev-parse", "--verify", "-q", "refs/remotes/origin/updates"], top).returncode == 0
    if is_newbranch and has_updates:
        print("Branch guard: changes go on the one working branch, updates (git checkout updates), not a new branch.", file=sys.stderr)
        return 2
    if is_commit and branch == "main" and has_updates:
        print("Branch guard: don't commit on main. Commit on updates, then when the user says push it, fast-forward main to updates "
              "(git checkout main && git merge --ff-only updates && git push origin main).", file=sys.stderr)
        return 2

    if is_merge and branch == "main":
        print("Docs guard: the docs branch must never be merged into main. The documentation stays on its own branch.", file=sys.stderr)
        return 2
    if is_push and re.search(r"\bdocs:(refs/heads/)?main\b", cmd) or (is_push and branch == "docs" and re.search(r":(refs/heads/)?main\b|\bpush\b[^;&|]*\bmain\b", cmd)):
        print("Docs guard: pushing the docs branch to main is not allowed. Push it to the docs branch only.", file=sys.stderr)
        return 2
    if is_commit and branch == "main":
        changed = set(run(["git", "diff", "HEAD", "--name-only"], top).stdout.split())
        changed |= set(run(["git", "ls-files", "--others", "--exclude-standard"], top).stdout.split())
        docs = sorted(f for f in changed if f.startswith("docs/"))
        if docs:
            print("Docs guard: these documentation files would be committed to main: " + ", ".join(docs)
                  + ". The documentation lives only on the docs branch (use the docs-updater agent). Remove them from main and commit again.", file=sys.stderr)
            return 2

    if is_commit:
        changed = set(run(["git", "diff", "HEAD", "--name-only"], top).stdout.split())
        changed |= set(run(["git", "ls-files", "--others", "--exclude-standard"], top).stdout.split())
        # Photo privacy: manifest photos in the public repo must have the address boxes cut off. A new or changed
        # photo can only be committed once its exact content has been looked at and confirmed
        # (sh tools/release/photo-ok.sh <file>, which records its hash in .git/lpn-photos-ok).
        photos = sorted(f for f in changed if re.match(r"^tools/ocr-check/photos/.+\.(jpe?g|png|webp|heic)$", f, re.I)
                        and os.path.isfile(os.path.join(top, f)))
        if photos:
            try:
                ok = set(open(os.path.join(top, ".git", "lpn-photos-ok"), encoding="utf8").read().split())
            except Exception:
                ok = set()
            unchecked = [f for f in photos if run(["git", "hash-object", f], top).stdout.strip() not in ok]
            if unchecked:
                print("Photo privacy guard: these photos are going into the public repo: " + ", ".join(unchecked)
                      + ". Open each one (Read tool) and check that no address, name or phone number can be read, cropping it if needed."
                      " Then confirm it with: sh tools/release/photo-ok.sh " + " ".join(unchecked) + " and commit again.", file=sys.stderr)
                return 2
        app = sorted(f for f in changed if APP.match(f))
        if app:
            # The cache number only has to be higher than the live site's (origin/main), so a branch
            # that already bumped it doesn't need a new bump for every commit.
            def cache_of(text):
                m = re.search(r'const CACHE="lpn-log-v(\d+)"', text or "")
                return int(m.group(1)) if m else None
            try:
                now = cache_of(open(os.path.join(top, "sw.js"), encoding="utf8").read())
            except Exception:
                now = None
            live = cache_of(run(["git", "show", "origin/main:sw.js"], top).stdout)
            sw = run(["git", "diff", "HEAD", "--", "sw.js"], top).stdout
            bumped = (now is not None and live is not None and now > live) or re.search(r'^\+const CACHE="lpn-log-v\d+"', sw, re.M)
            # The same command bumps the cache before committing (tools/release/bump.sh, or a sed on sw.js's
            # lpn-log-vN placed before the commit): this check runs before the command, so trust that step.
            pre = cmd[:is_commit.start()]
            if not bumped and (re.search(r"tools/release/bump\.sh", pre) or re.search(r"\bsed\b[^;&|\n]*lpn-log-v[^;&|\n]*\bsw\.js\b", pre)):
                bumped = True
            if not bumped:
                print("Cache-bump guard: these app files changed but the cache name in sw.js did not: "
                      + ", ".join(app) + ". Increase CACHE in sw.js (lpn-log-vN -> vN+1) so phones pick up the update, then commit again "
                      "(sh tools/release/bump.sh does it, and can go in the same command before git commit).",
                      file=sys.stderr)
                return 2

    if is_push:
        # Pushing only the docs branch doesn't change the site, so skip the checks.
        if re.search(r"\bpush\b.*\bdocs\b", cmd) and not re.search(r"\bmain\b", cmd):
            return 0
        # The checks below run on the files on disk, not on what is pushed: an app or check file changed but not
        # committed would pass here and fail on GitHub (build 58: core.js left out of the commit). Block until it is
        # committed or put back.
        # New files that were never added count too (a new app file or check left out of the commit).
        st = run(["git", "status", "--porcelain", "--untracked-files=all"], top).stdout.splitlines()
        loose = sorted(l[3:].split(" -> ")[-1] for l in st if APP.match(l[3:].split(" -> ")[-1]) or re.match(r"^(config\.js|sw\.js|tests/|[^/]+\.js$)", l[3:].split(" -> ")[-1]))
        if loose:
            print("Uncommitted-changes guard: these files are new or changed but not committed, so the push wouldn't include them: "
                  + ", ".join(loose) + ". Commit them (git add + git commit), or put changed ones back (git checkout -- <file>) and delete new ones you don't want, then push again.", file=sys.stderr)
            return 2
        env = dict(os.environ)
        try:
            env["NODE_PATH"] = run(["npm", "root", "-g"], top).stdout.strip() + (":" + env["NODE_PATH"] if env.get("NODE_PATH") else "")
        except Exception:
            pass
        try:
            r = subprocess.run(["node", "tests/run.js"], cwd=top, capture_output=True, text=True, timeout=280, env=env)
        except subprocess.TimeoutExpired:
            print("Run-tests-before-push: the checks took too long, so the push was stopped. Run npm test and try again.", file=sys.stderr)
            return 2
        if r.returncode != 0:
            fails = [l.strip() for l in r.stdout.splitlines() if l.strip().startswith("FAIL") or "passed," in l]
            print("Run-tests-before-push: the automatic checks failed, so the push was stopped.\n" + "\n".join(fails[-15:] or [r.stderr[-1500:]]), file=sys.stderr)
            return 2
    return 0

if __name__ == "__main__":
    sys.exit(main())
