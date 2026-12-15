# oss-radar

**Find open-source issues nobody has claimed yet.**

Most issue finders only look at labels (`good first issue`, `help wanted`). By the time you
finish a fix, someone else has already opened a pull request — often within a minute.
`oss-radar` checks every issue's timeline for **linked pull requests** and tells you which
issues are still free, for humans and for coding agents (CLI + MCP server).

```
$ oss-radar scan --repo stablyai/orca --label bug --unclaimed --max-age 3d

ISSUE   AGE    CMTS  CLAIM  TITLE
#67839  6h     0c    free   [Bug] Cloud sign-in expires every 1-2 days ...
#64925  2d 8h  0c    free   [Bug] Errors after Updated to Version 1.4.306
#67990  4h     1c    free   [Bug]: 链接cursor不稳定 ...
```

## What "unclaimed" means

For every issue, oss-radar reads GitHub's issue timeline and collects every pull request
that cross-references it:

| Claim state      | Meaning                                   | Counted by `--unclaimed` |
| ---------------- | ----------------------------------------- | ------------------------ |
| `none`           | No pull request references the issue      | yes                      |
| `closed-pr-only` | A PR was linked but closed without merge  | yes (shown as `free (PR closed)`) |
| `open-pr`        | An open PR is already working on it       | no                       |
| `merged-pr`      | A merged PR already fixed it              | no                       |

## Install & use

```bash
# from the GitHub release tarball (works before the npm registry release; needs Node.js 18+)
npm install -g https://github.com/wangyaofenghist/oss-radar/releases/download/v0.1.0/oss-radar-0.1.0.tgz
oss-radar scan --repo owner/name --label bug --unclaimed --max-age 7d

# or run straight from the repository (builds on install)
npx -y github:wangyaofenghist/oss-radar scan --repo owner/name --unclaimed

# once published to npm
npx -y oss-radar scan --repo owner/name
```

### CLI

```text
oss-radar scan --repo owner/name [options]
oss-radar status --repo owner/name --issue <number> [--json]
oss-radar mcp
```

`scan` options:

| Option | Description |
| ------ | ----------- |
| `--repo <owner/name>` | Repository (also accepts a GitHub URL) |
| `--label <name>` | Only issues with this label (repeatable; all labels must match) |
| `--unclaimed` | Drop issues with an open or merged PR linked |
| `--max-age <age>` | Created within `30m`, `12h`, `7d`, or a number of hours |
| `--limit <n>` | Issues to print (default 20) |
| `--candidates <n>` | Issues inspected before filtering (default `max(3*limit, 60)`) |
| `--sort <newest\|comments\|updated>` | Order before picking candidates (default `newest`) |
| `--skip-file <path>` | Ignore issue numbers listed in this file (one per line) |
| `--remember <path>` | Append printed issue numbers to this file |
| `--json` | Machine-readable output |
| `--token <token>` | GitHub token (default: `GITHUB_TOKEN` or `GH_TOKEN`) |

A token is optional for public repositories. Unauthenticated requests are limited to
60/hour; authenticated requests get 5000/hour, which is what a scan of a large repository
needs (one timeline request per issue).

### MCP server (for Claude Code, Codex, Orca and other agents)

`oss-radar mcp` speaks MCP over stdio and exposes two tools:

- `scan_unclaimed_issues` — `repo`, optional `labels`, `max_age_hours`, `limit`, `sort`
- `issue_claim_status` — `repo`, `number`

Example client configuration:

```json
{
  "mcpServers": {
    "oss-radar": {
      "command": "npx",
      "args": ["-y", "oss-radar", "mcp"],
      "env": { "GITHUB_TOKEN": "ghp_your_token" }
    }
  }
}
```

### Library

```ts
import { scanIssues, issueStatus } from 'oss-radar'

const result = await scanIssues({
  repo: 'stablyai/orca',
  labels: ['bug'],
  unclaimedOnly: true,
  maxAgeHours: 72,
  limit: 10
})
console.log(result.issues)
```

## Limits

- Timeline events are read with one page of 100 events per issue; extremely long threads
  could hide a link further down.
- GitHub's issue list endpoint returns pull requests too; oss-radar filters them out.
- Closed-without-merge PRs count as unclaimed, but may mean someone gave up — check the
  linked PR before investing time.
- Not atomic: two people running the tool at the same time see the same free list.

## Development

```bash
npm install
npm test        # vitest, no network needed
npm run build
node dist/cli.js --help
```

MIT licensed.

---

## 中文说明

`oss-radar` 用来找**还没被别人认领的开源 issue**。常见的 issue 聚合只按标签筛选，等你改完
才发现别人已经开了 PR（有时只差一分钟）。oss-radar 会读每个 issue 的时间线，找出所有引用它
的 PR，并给出认领状态：

- `free`：没有人开 PR → 可以放心做
- `free (PR closed)`：有人试过但 PR 已关闭未合并 → 可做，但先看一眼对方进度
- `open PR #N` / `merged #N`：正在做 / 已修复 → `--unclaimed` 会过滤掉

用法：

```bash
npx oss-radar scan --repo owner/name --label bug --unclaimed --max-age 7d
npx oss-radar status --repo owner/name --issue 123
```

也可以作为 **MCP Server** 接入 Claude Code / Codex / Orca 等编码智能体（`oss-radar mcp`），
让 agent 自己先查"这个 issue 有没有人做"。
