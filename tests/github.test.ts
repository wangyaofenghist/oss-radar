import { describe, expect, it } from 'vitest'
import { GitHubClient, GitHubError, parseRepo, type FetchLike } from '../src/github.js'

function response(status: number, body: unknown) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body)
  }
}

describe('parseRepo', () => {
  it('accepts owner/repo, URLs, and .git suffixes', () => {
    expect(parseRepo('stablyai/orca')).toEqual({ owner: 'stablyai', repo: 'orca' })
    expect(parseRepo('https://github.com/stablyai/orca.git')).toEqual({
      owner: 'stablyai',
      repo: 'orca'
    })
    expect(parseRepo('github.com/microsoft/FreeHand/')).toEqual({
      owner: 'microsoft',
      repo: 'FreeHand'
    })
  })

  it('rejects non-repository input', () => {
    expect(() => parseRepo('orca')).toThrow(/Invalid repository/)
  })
})

describe('GitHubClient', () => {
  it('paginates open issues and sends the token', async () => {
    const calls: Array<{ url: string; auth?: string }> = []
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, auth: init?.headers?.Authorization })
      const page = new URL(url).searchParams.get('page')
      if (page === '1') {
        return response(200, [{ number: 1 }, { number: 2 }])
      }
      return response(200, [{ number: 3 }])
    }
    const client = new GitHubClient({ token: 'secret', fetch: fetchImpl })
    const issues = await client.listOpenIssues('o/r', { perPage: 2, labels: ['bug', 'help wanted'] })
    expect(issues.map((issue) => issue.number)).toEqual([1, 2, 3])
    expect(calls).toHaveLength(2)
    expect(calls[0]!.auth).toBe('Bearer secret')
    const first = new URL(calls[0]!.url)
    expect(first.pathname).toBe('/repos/o/r/issues')
    expect(first.searchParams.get('state')).toBe('open')
    expect(first.searchParams.get('labels')).toBe('bug,help wanted')
  })

  it('retries a 5xx response and then succeeds', async () => {
    let attempts = 0
    const fetchImpl: FetchLike = async () => {
      attempts++
      return attempts === 1 ? response(503, { message: 'unavailable' }) : response(200, [{ number: 9 }])
    }
    const client = new GitHubClient({ token: 't', fetch: fetchImpl })
    const issues = await client.listOpenIssues('o/r')
    expect(issues.map((issue) => issue.number)).toEqual([9])
    expect(attempts).toBe(2)
  })

  it('explains common failures', async () => {
    const unauthorized = new GitHubClient({
      token: 'bad',
      fetch: async () => response(401, { message: 'Bad credentials' })
    })
    await expect(unauthorized.listOpenIssues('o/r')).rejects.toThrow(/401/)
    const missing = new GitHubClient({ fetch: async () => response(404, { message: 'Not Found' }) })
    await expect(missing.getIssue('o/r', 1)).rejects.toThrow(/Not found \(404\)/)
    try {
      await missing.getTimeline('o/r', 1)
    } catch (error) {
      expect(error).toBeInstanceOf(GitHubError)
      expect((error as GitHubError).status).toBe(404)
    }
  })
})
