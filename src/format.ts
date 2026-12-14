import type { ScannedIssue } from './types.js'

export function formatAge(hours: number): string {
  if (hours < 1) {
    return `${Math.max(1, Math.round(hours * 60))}m`
  }
  if (hours < 24) {
    return `${Math.round(hours)}h`
  }
  const days = Math.floor(hours / 24)
  const rest = Math.round(hours - days * 24)
  return rest > 0 ? `${days}d ${rest}h` : `${days}d`
}

export function claimLabel(issue: ScannedIssue): string {
  if (issue.claim === 'open-pr') {
    const pr = issue.linkedPrs.find((candidate) => candidate.state === 'open')
    return pr ? `open PR #${pr.number}` : 'open PR'
  }
  if (issue.claim === 'merged-pr') {
    const pr = issue.linkedPrs.find((candidate) => candidate.merged)
    return pr ? `merged #${pr.number}` : 'merged'
  }
  if (issue.claim === 'closed-pr-only') {
    return 'free (PR closed)'
  }
  return issue.assignees.length > 0 ? `assigned ${issue.assignees.join(',')}` : 'free'
}

export function formatTable(issues: readonly ScannedIssue[]): string {
  if (issues.length === 0) {
    return 'No issues matched.'
  }
  const rows = issues.map((issue) => [
    `#${issue.number}`,
    formatAge(issue.ageHours),
    `${issue.comments}c`,
    claimLabel(issue),
    issue.title
  ])
  const header = ['ISSUE', 'AGE', 'CMTS', 'CLAIM', 'TITLE']
  const widths = header.map((column, index) =>
    Math.max(column.length, ...rows.map((row) => row[index]!.length))
  )
  const line = (row: string[]) =>
    row.map((cell, index) => cell.padEnd(widths[index]!)).join('  ').trimEnd()
  return [line(header), ...rows.map(line)].join('\n')
}
