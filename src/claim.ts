import type { ClaimState, LinkedPullRequest, TimelineEvent } from './types.js'

/** Pull requests that reference the issue, newest first, one per PR number. */
export function linkedPrsFromTimeline(events: readonly TimelineEvent[]): LinkedPullRequest[] {
  const byNumber = new Map<number, LinkedPullRequest>()
  for (const event of events) {
    if (event.event !== 'cross-referenced') {
      continue
    }
    const source = event.source?.issue
    if (!source || !source.pull_request || typeof source.number !== 'number') {
      continue
    }
    if (byNumber.has(source.number)) {
      continue
    }
    byNumber.set(source.number, {
      number: source.number,
      url: source.html_url ?? '',
      state: source.state === 'open' ? 'open' : 'closed',
      merged: Boolean(source.pull_request.merged_at),
      ...(source.title ? { title: source.title } : {})
    })
  }
  return [...byNumber.values()].sort((a, b) => b.number - a.number)
}

export function claimStateOf(prs: readonly LinkedPullRequest[]): ClaimState {
  if (prs.some((pr) => pr.merged)) {
    return 'merged-pr'
  }
  if (prs.some((pr) => pr.state === 'open')) {
    return 'open-pr'
  }
  if (prs.length > 0) {
    return 'closed-pr-only'
  }
  return 'none'
}

/** Safe to pick up: no open PR racing for it and no merged fix already in. */
export function isUnclaimed(claim: ClaimState): boolean {
  return claim === 'none' || claim === 'closed-pr-only'
}

/** "7d", "48h", "30m", or a bare number of hours -> hours. */
export function parseAgeHours(text: string): number {
  const match = /^\s*(\d+(?:\.\d+)?)\s*([dhm]?)\s*$/i.exec(text)
  if (!match) {
    throw new Error(`Invalid age "${text}". Use a number of hours (e.g. 48) or a suffix: 30m, 12h, 7d.`)
  }
  const value = Number(match[1])
  const unit = (match[2] ?? 'h').toLowerCase()
  return unit === 'd' ? value * 24 : unit === 'm' ? value / 60 : value
}

export function ageHoursSince(iso: string, now: Date = new Date()): number {
  const at = Date.parse(iso)
  if (Number.isNaN(at)) {
    return 0
  }
  return Math.max(0, (now.getTime() - at) / 3_600_000)
}
