import { describe, expect, it } from 'vitest'
import { claimLabel, formatAge, formatTable } from '../src/format.js'
import type { ScannedIssue } from '../src/types.js'

const issue = (overrides: Partial<ScannedIssue>): ScannedIssue => ({
  number: 1,
  title: 'Fix the thing',
  url: 'https://github.com/o/r/issues/1',
  createdAt: '2026-12-10T00:00:00Z',
  ageHours: 3,
  comments: 0,
  labels: [],
  assignees: [],
  claim: 'none',
  linkedPrs: [],
  ...overrides
})

describe('formatAge', () => {
  it('formats minutes, hours and days', () => {
    expect(formatAge(0.2)).toBe('12m')
    expect(formatAge(5.4)).toBe('5h')
    expect(formatAge(50)).toBe('2d 2h')
    expect(formatAge(48)).toBe('2d')
  })
})

describe('claimLabel', () => {
  it('names the linked PR or the free state', () => {
    expect(claimLabel(issue({}))).toBe('free')
    expect(claimLabel(issue({ assignees: ['alice'] }))).toBe('assigned alice')
    expect(claimLabel(issue({ claim: 'closed-pr-only' }))).toBe('free (PR closed)')
    expect(
      claimLabel(
        issue({
          claim: 'open-pr',
          linkedPrs: [{ number: 12, url: '', state: 'open', merged: false }]
        })
      )
    ).toBe('open PR #12')
    expect(
      claimLabel(
        issue({
          claim: 'merged-pr',
          linkedPrs: [{ number: 13, url: '', state: 'closed', merged: true }]
        })
      )
    ).toBe('merged #13')
  })
})

describe('formatTable', () => {
  it('prints a header and one row per issue', () => {
    const table = formatTable([
      issue({ number: 7, title: 'A bug', ageHours: 2 }),
      issue({ number: 8, title: 'Another', claim: 'open-pr', linkedPrs: [{ number: 9, url: '', state: 'open', merged: false }] })
    ])
    const lines = table.split('\n')
    expect(lines[0]).toMatch(/^ISSUE\s+AGE\s+CMTS\s+CLAIM\s+TITLE$/)
    expect(lines[1]).toContain('#7')
    expect(lines[1]).toContain('A bug')
    expect(lines[2]).toContain('open PR #9')
  })

  it('says so when nothing matched', () => {
    expect(formatTable([])).toBe('No issues matched.')
  })
})
