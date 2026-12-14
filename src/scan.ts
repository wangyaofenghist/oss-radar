import { ageHoursSince, claimStateOf, isUnclaimed, linkedPrsFromTimeline } from './claim.js'
import { GitHubClient } from './github.js'
import type { IssueJson, ScanResult, ScannedIssue } from './types.js'

export type ScanOptions = {
  repo: string
  labels?: string[]
  maxAgeHours?: number
  /** Issues to return. */
  limit?: number
  /** Issues to inspect (timeline lookups) before filtering. */
  candidateLimit?: number
  sort?: 'newest' | 'comments' | 'updated'
  unclaimedOnly?: boolean
  skip?: ReadonlySet<number>
  client?: GitHubClient
  now?: Date
  concurrency?: number
  perPage?: number
  maxPages?: number
}

function labelsOf(issue: IssueJson): string[] {
  return (issue.labels ?? []).map((label) => (typeof label === 'string' ? label : label.name))
}

function assigneesOf(issue: IssueJson): string[] {
  return (issue.assignees ?? []).flatMap((who) => (who?.login ? [who.login] : []))
}

export async function scanIssues(options: ScanOptions): Promise<ScanResult> {
  const client = options.client ?? new GitHubClient()
  const now = options.now ?? new Date()
  const limit = options.limit ?? 20
  const candidateLimit = options.candidateLimit ?? Math.max(limit * 3, 60)
  const concurrency = Math.max(1, options.concurrency ?? 4)

  const raw = await client.listOpenIssues(options.repo, {
    labels: options.labels,
    perPage: options.perPage,
    maxPages: options.maxPages
  })

  let candidates = raw.filter((issue) => !issue.pull_request)
  if (options.skip?.size) {
    candidates = candidates.filter((issue) => !options.skip!.has(issue.number))
  }
  if (options.maxAgeHours !== undefined) {
    candidates = candidates.filter(
      (issue) => ageHoursSince(issue.created_at, now) <= options.maxAgeHours!
    )
  }
  const sort = options.sort ?? 'newest'
  candidates = [...candidates].sort((a, b) => {
    if (sort === 'comments') {
      return a.comments - b.comments
    }
    if (sort === 'updated') {
      return Date.parse(b.updated_at ?? b.created_at) - Date.parse(a.updated_at ?? a.created_at)
    }
    return Date.parse(b.created_at) - Date.parse(a.created_at)
  })
  candidates = candidates.slice(0, candidateLimit)

  const scanned = await mapPool(candidates, concurrency, async (issue) => {
    const timeline = await client.getTimeline(options.repo, issue.number)
    const linkedPrs = linkedPrsFromTimeline(timeline)
    const claim = claimStateOf(linkedPrs)
    const result: ScannedIssue = {
      number: issue.number,
      title: issue.title,
      url: issue.html_url,
      ...(issue.user?.login ? { author: issue.user.login } : {}),
      createdAt: issue.created_at,
      ...(issue.updated_at ? { updatedAt: issue.updated_at } : {}),
      ageHours: Math.round(ageHoursSince(issue.created_at, now) * 10) / 10,
      comments: issue.comments ?? 0,
      labels: labelsOf(issue),
      assignees: assigneesOf(issue),
      claim,
      linkedPrs
    }
    return result
  })

  const filtered = options.unclaimedOnly ? scanned.filter((issue) => isUnclaimed(issue.claim)) : scanned
  return {
    repo: options.repo,
    scannedAt: now.toISOString(),
    counts: {
      candidates: raw.filter((issue) => !issue.pull_request).length,
      checked: candidates.length,
      unclaimed: scanned.filter((issue) => isUnclaimed(issue.claim)).length
    },
    issues: filtered.slice(0, limit)
  }
}

export async function issueStatus(
  repo: string,
  number: number,
  client: GitHubClient = new GitHubClient(),
  now: Date = new Date()
): Promise<ScannedIssue> {
  const issue = await client.getIssue(repo, number)
  const timeline = await client.getTimeline(repo, number)
  const linkedPrs = linkedPrsFromTimeline(timeline)
  return {
    number: issue.number,
    title: issue.title,
    url: issue.html_url,
    ...(issue.user?.login ? { author: issue.user.login } : {}),
    createdAt: issue.created_at,
    ...(issue.updated_at ? { updatedAt: issue.updated_at } : {}),
    ageHours: Math.round(ageHoursSince(issue.created_at, now) * 10) / 10,
    comments: issue.comments ?? 0,
    labels: labelsOf(issue),
    assignees: assigneesOf(issue),
    claim: claimStateOf(linkedPrs),
    linkedPrs
  }
}

async function mapPool<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    for (;;) {
      const index = next++
      if (index >= items.length) {
        return
      }
      results[index] = await worker(items[index]!, index)
    }
  })
  await Promise.all(runners)
  return results
}
