#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFileSync, appendFileSync, existsSync } from 'node:fs'
import { parseAgeHours } from './claim.js'
import { formatTable } from './format.js'
import { GitHubClient, GitHubError, parseRepo } from './github.js'
import { scanIssues, issueStatus, type ScanOptions } from './scan.js'
import { serveMcp } from './mcp.js'

const HELP = `oss-radar — find open-source issues nobody has claimed yet

Usage:
  oss-radar scan --repo owner/name [options]
  oss-radar status --repo owner/name --issue <number> [--json]
  oss-radar mcp
  oss-radar --help

scan options:
  --repo <owner/name>       Repository to scan (required; also accepts a GitHub URL)
  --label <name>            Only issues with this label (repeatable; all labels must match)
  --unclaimed               Keep only issues with no open or merged PR linked
  --max-age <age>           Only issues created within this age: 30m, 12h, 7d, or hours
  --limit <n>               Issues to print (default 20)
  --candidates <n>          Issues to inspect before filtering (default max(3*limit, 60))
  --sort <newest|comments|updated>   Order before taking candidates (default newest)
  --skip-file <path>        Ignore issue numbers listed in this file (one per line)
  --remember <path>         Append printed issue numbers to this file
  --json                    Print JSON instead of a table
  --token <token>           GitHub token (default: GITHUB_TOKEN or GH_TOKEN)

A token is optional for public repositories but recommended: unauthenticated
requests are limited to 60/hour, authenticated ones to 5000/hour.
`

const VERSION = '0.1.0'

async function main(argv: string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      repo: { type: 'string' },
      label: { type: 'string', multiple: true },
      unclaimed: { type: 'boolean', default: false },
      'max-age': { type: 'string' },
      limit: { type: 'string' },
      candidates: { type: 'string' },
      sort: { type: 'string' },
      'skip-file': { type: 'string' },
      remember: { type: 'string' },
      issue: { type: 'string' },
      json: { type: 'boolean', default: false },
      token: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false }
    }
  })

  if (values.help || positionals[0] === 'help') {
    process.stdout.write(HELP)
    return 0
  }
  if (values.version) {
    process.stdout.write(`${VERSION}\n`)
    return 0
  }
  const command = positionals[0] ?? (values.repo ? 'scan' : 'help')
  if (command === 'help') {
    process.stdout.write(HELP)
    return 0
  }
  if (command === 'mcp') {
    await serveMcp(values.token ? new GitHubClient({ token: values.token }) : undefined)
    return 0
  }

  const repoInput = values.repo
  if (!repoInput) {
    throw new Error('Missing --repo owner/name.')
  }
  const parsed = parseRepo(repoInput)
  const repo = `${parsed.owner}/${parsed.repo}`
  const client = new GitHubClient(values.token ? { token: values.token } : {})

  if (command === 'status') {
    const number = Number(values.issue)
    if (!Number.isInteger(number) || number <= 0) {
      throw new Error('Missing or invalid --issue <number>.')
    }
    const issue = await issueStatus(repo, number, client)
    if (values.json) {
      process.stdout.write(`${JSON.stringify(issue, null, 2)}\n`)
    } else {
      process.stdout.write(`${formatTable([issue])}\n`)
    }
    return 0
  }

  if (command !== 'scan') {
    throw new Error(`Unknown command "${command}". Run oss-radar --help.`)
  }

  const sort = values.sort ?? 'newest'
  if (sort !== 'newest' && sort !== 'comments' && sort !== 'updated') {
    throw new Error('--sort must be newest, comments, or updated.')
  }
  const limit = values.limit ? Number(values.limit) : 20
  const candidates = values.candidates ? Number(values.candidates) : undefined
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error('--limit must be a positive integer.')
  }
  const skip = values['skip-file'] ? readNumberFile(values['skip-file']) : new Set<number>()
  const options: ScanOptions = {
    repo,
    client,
    labels: values.label,
    maxAgeHours: values['max-age'] ? parseAgeHours(values['max-age']) : undefined,
    limit,
    candidateLimit: candidates,
    sort,
    unclaimedOnly: values.unclaimed,
    skip
  }
  const result = await scanIssues(options)
  if (values.remember) {
    appendNumbers(values.remember, result.issues.map((issue) => issue.number))
  }
  if (values.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    return 0
  }
  process.stdout.write(`${formatTable(result.issues)}\n`)
  process.stdout.write(
    `\n${repo}: ${result.issues.length} shown, ${result.counts.unclaimed} unclaimed of ${result.counts.checked} checked (${result.counts.candidates} open issues).\n`
  )
  return 0
}

function readNumberFile(path: string): Set<number> {
  if (!existsSync(path)) {
    return new Set()
  }
  return new Set(
    readFileSync(path, 'utf8')
      .split(/\s+/)
      .map((token) => Number(token.replace(/^#/, '')))
      .filter((value) => Number.isInteger(value) && value > 0)
  )
}

function appendNumbers(path: string, numbers: readonly number[]): void {
  if (numbers.length === 0) {
    return
  }
  const existing = readNumberFile(path)
  const fresh = numbers.filter((number) => !existing.has(number))
  if (fresh.length > 0) {
    appendFileSync(path, `${fresh.join('\n')}\n`)
  }
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`oss-radar: ${message}\n`)
    process.exitCode = error instanceof GitHubError ? 2 : 1
  })
