import { describe, expect, it } from 'vitest'
import {
  claimStateOf,
  isUnclaimed,
  linkedPrsFromTimeline,
  parseAgeHours
} from '../src/claim.js'
import type { TimelineEvent } from '../src/types.js'

const prEvent = (
  number: number,
  state: 'open' | 'closed',
  mergedAt: string | null = null
): TimelineEvent => ({
  event: 'cross-referenced',
  source: {
    issue: {
      number,
      title: `PR ${number}`,
      html_url: `https://github.com/o/r/pull/${number}`,
      state,
      pull_request: { merged_at: mergedAt }
    }
  }
})

describe('linkedPrsFromTimeline', () => {
  it('maps cross-referenced pull requests only', () => {
    const events: TimelineEvent[] = [
      { event: 'labeled' },
      { event: 'cross-referenced', source: { issue: { number: 7, pull_request: null, state: 'open' } } },
      prEvent(42, 'open'),
      prEvent(41, 'closed', '2026-12-01T00:00:00Z'),
      prEvent(43, 'closed')
    ]
    expect(linkedPrsFromTimeline(events)).toEqual([
      { number: 43, url: 'https://github.com/o/r/pull/43', state: 'closed', merged: false, title: 'PR 43' },
      { number: 42, url: 'https://github.com/o/r/pull/42', state: 'open', merged: false, title: 'PR 42' },
      { number: 41, url: 'https://github.com/o/r/pull/41', state: 'closed', merged: true, title: 'PR 41' }
    ])
  })

  it('keeps one entry per pull request number', () => {
    expect(linkedPrsFromTimeline([prEvent(5, 'open'), prEvent(5, 'open')])).toHaveLength(1)
  })
})

describe('claimStateOf', () => {
  it('reports merged over open, open over closed-only, and none', () => {
    expect(claimStateOf([])).toBe('none')
    expect(claimStateOf([{ number: 1, url: '', state: 'closed', merged: false }])).toBe('closed-pr-only')
    expect(
      claimStateOf([
        { number: 1, url: '', state: 'closed', merged: false },
        { number: 2, url: '', state: 'open', merged: false }
      ])
    ).toBe('open-pr')
    expect(
      claimStateOf([
        { number: 2, url: '', state: 'open', merged: false },
        { number: 3, url: '', state: 'closed', merged: true }
      ])
    ).toBe('merged-pr')
  })

  it('only none and closed-pr-only count as unclaimed', () => {
    expect(isUnclaimed('none')).toBe(true)
    expect(isUnclaimed('closed-pr-only')).toBe(true)
    expect(isUnclaimed('open-pr')).toBe(false)
    expect(isUnclaimed('merged-pr')).toBe(false)
  })
})

describe('parseAgeHours', () => {
  it('parses minutes, hours, days and bare hours', () => {
    expect(parseAgeHours('30m')).toBeCloseTo(0.5)
    expect(parseAgeHours('12h')).toBe(12)
    expect(parseAgeHours('7d')).toBe(168)
    expect(parseAgeHours('48')).toBe(48)
    expect(parseAgeHours(' 1.5d ')).toBe(36)
  })

  it('rejects malformed values', () => {
    expect(() => parseAgeHours('soon')).toThrow(/Invalid age/)
    expect(() => parseAgeHours('7w')).toThrow(/Invalid age/)
  })
})
