import { describe, expect, it } from 'vitest'
import type { GitHubClient } from '../src/github.js'
import { issueStatus, scanIssues } from '../src/scan.js'
import type { IssueJson, TimelineEvent } from '../src/types.js'

type FakeData = {
  issues: IssueJson[]
  timelines: Record<number, TimelineEvent[]>
}

function fakeClient(data: FakeData): GitHubClient {
  return {
    listOpenIssues: async () => data.issues,
    getIssue: async (_repo: string, number: number) => {
      const found = data.issues.find((issue) => issue.number === number)
      if (!found) {
        throw new Error(`missing issue ${number}`)
      }
      return found
    },
    getTimeline: async (_repo: string, number: number) => data.timelines[number] ?? []
  } as unknown as GitHubClient
}

const issue = (
  number: number,
  overrides: Partial<IssueJson> = {}
): IssueJson => ({
  number,
  title: `Issue ${number}`,
  html_url: `https://github.com/o/r/issues/${number}`,
  created_at: '2026-12-10T00:00:00Z',
  updated_at: '2026-12-10T00:00:00Z',
  comments: 0,
  labels: [],
  assignees: [],
  user: { login: 'reporter' },
  ...overrides
})

const prLink = (number: number, merged = false): TimelineEvent => ({
  event: 'cross-referenced',
  source: {
    issue: {
      number,
      title: `PR ${number}`,
      html_url: `https://github.com/o/r/pull/${number}`,
      state: merged ? 'closed' : 'open',
      pull_request: { merged_at: merged ? '2026-12-11T00:00:00Z' : null }
    }
  }
})

const NOW = new Date('2026-12-14T00:00:00Z')

describe('scanIssues', () => {
  const data: FakeData = {
    issues: [
      issue(1, { created_at: '2026-12-13T23:00:00Z', comments: 2, labels: [{ name: 'bug' }] }),
      issue(2, { created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-13T00:00:00Z', comments: 0 }),
      issue(3, { created_at: '2026-12-12T00:00:00Z', updated_at: '2026-12-11T00:00:00Z', comments: 1 }),
      issue(4, { created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-12T00:00:00Z', comments: 5 }),
      { ...issue(5), pull_request: { url: 'https://api.github.com/x' } }
    ],
    timelines: {
      1: [prLink(100)],
      2: [],
      3: [prLink(101, true)],
      4: []
    }
  }

  it('excludes pull requests and reports claim state per issue', async () => {
    const result = await scanIssues({ repo: 'o/r', client: fakeClient(data), now: NOW })
    expect(result.issues.map((entry) => [entry.number, entry.claim])).toEqual([
      [1, 'open-pr'],
      [3, 'merged-pr'],
      [2, 'none'],
      [4, 'none']
    ])
    expect(result.counts).toEqual({ candidates: 4, checked: 4, unclaimed: 2 })
    expect(result.issues[0]).toMatchObject({
      labels: ['bug'],
      assignees: [],
      author: 'reporter',
      comments: 2
    })
  })

  it('filters to unclaimed issues and respects the limit', async () => {
    const result = await scanIssues({
      repo: 'o/r',
      client: fakeClient(data),
      now: NOW,
      unclaimedOnly: true,
      limit: 1
    })
    expect(result.issues.map((entry) => entry.number)).toEqual([2])
    expect(result.counts.unclaimed).toBe(2)
  })

  it('applies max age, skip list, sort and label pass-through', async () => {
    let seenLabels: string[] | undefined
    const client = fakeClient(data)
    const original = client.listOpenIssues.bind(client)
    ;(client as unknown as { listOpenIssues: typeof client.listOpenIssues }).listOpenIssues = async (
      repo,
      options
    ) => {
      seenLabels = options?.labels
      return original(repo, options)
    }
    const result = await scanIssues({
      repo: 'o/r',
      client,
      now: NOW,
      labels: ['good first issue', 'bug'],
      maxAgeHours: 100,
      skip: new Set([1]),
      sort: 'comments'
    })
    expect(seenLabels).toEqual(['good first issue', 'bug'])
    expect(result.issues.map((entry) => entry.number)).toEqual([2, 3])
  })

  it('sorts by fewest comments and by recently updated', async () => {
    const byComments = await scanIssues({ repo: 'o/r', client: fakeClient(data), now: NOW, sort: 'comments' })
    expect(byComments.issues.map((entry) => entry.number)).toEqual([2, 3, 1, 4])
    const byUpdated = await scanIssues({
      repo: 'o/r',
      client: fakeClient(data),
      now: NOW,
      sort: 'updated'
    })
    expect(byUpdated.issues.map((entry) => entry.number)).toEqual([2, 4, 3, 1])
  })
})

describe('issueStatus', () => {
  it('reports one issue with its linked PRs', async () => {
    const result = await issueStatus(
      'o/r',
      4,
      fakeClient({
        issues: [issue(4, { comments: 1 })],
        timelines: { 4: [prLink(9, false)] }
      }),
      NOW
    )
    expect(result).toMatchObject({
      number: 4,
      claim: 'open-pr',
      ageHours: 96,
      linkedPrs: [{ number: 9, state: 'open', merged: false }]
    })
  })
})
