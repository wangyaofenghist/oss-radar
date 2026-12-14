import type { IssueJson, RepoRef, TimelineEvent } from './types.js'

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'GitHubError'
  }
}

export type FetchResponse = {
  ok: boolean
  status: number
  text(): Promise<string>
  json(): Promise<unknown>
}

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal }
) => Promise<FetchResponse>

/** Accepts "owner/repo", "github.com/owner/repo", or a GitHub URL ending in .git. */
export function parseRepo(input: string): RepoRef {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
  const match = /^([\w.-]+)\/([\w.-]+)$/.exec(cleaned)
  if (!match) {
    throw new Error(`Invalid repository "${input}". Expected owner/repo.`)
  }
  return { owner: match[1]!, repo: match[2]! }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class GitHubClient {
  private readonly token?: string
  private readonly doFetch: FetchLike
  private readonly baseUrl: string

  constructor(options: { token?: string; fetch?: FetchLike; baseUrl?: string } = {}) {
    this.token = options.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN
    this.doFetch =
      options.fetch ??
      ((url, init) =>
        fetch(url, init) as unknown as Promise<FetchResponse>)
    this.baseUrl = options.baseUrl ?? 'https://api.github.com'
  }

  async listOpenIssues(
    repoInput: RepoRef | string,
    options: { labels?: string[]; maxPages?: number; perPage?: number } = {}
  ): Promise<IssueJson[]> {
    const { owner, repo } =
      typeof repoInput === 'string' ? parseRepo(repoInput) : repoInput
    const perPage = options.perPage ?? 100
    const maxPages = options.maxPages ?? 5
    const issues: IssueJson[] = []
    for (let page = 1; page <= maxPages; page++) {
      const params = new URLSearchParams({
        state: 'open',
        per_page: String(perPage),
        page: String(page),
        sort: 'created',
        direction: 'desc'
      })
      if (options.labels?.length) {
        params.set('labels', options.labels.join(','))
      }
      const pageItems = await this.getJson<IssueJson[]>(
        `/repos/${owner}/${repo}/issues?${params}`
      )
      if (!Array.isArray(pageItems)) {
        break
      }
      issues.push(...pageItems)
      if (pageItems.length < perPage) {
        break
      }
    }
    return issues
  }

  async getIssue(repoInput: RepoRef | string, number: number): Promise<IssueJson> {
    const { owner, repo } =
      typeof repoInput === 'string' ? parseRepo(repoInput) : repoInput
    return this.getJson<IssueJson>(`/repos/${owner}/${repo}/issues/${number}`)
  }

  async getTimeline(repoInput: RepoRef | string, number: number): Promise<TimelineEvent[]> {
    const { owner, repo } =
      typeof repoInput === 'string' ? parseRepo(repoInput) : repoInput
    const events = await this.getJson<TimelineEvent[]>(
      `/repos/${owner}/${repo}/issues/${number}/timeline?per_page=100`
    )
    return Array.isArray(events) ? events : []
  }

  private async getJson<T>(path: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'oss-radar'
      }
      if (this.token) {
        headers.Authorization = `Bearer ${this.token}`
      }
      const res = await this.doFetch(`${this.baseUrl}${path}`, { headers })
      if (res.ok) {
        return (await res.json()) as T
      }
      const retryable = res.status === 429 || res.status >= 500
      if (retryable && attempt < 2) {
        await sleep(400 * 2 ** attempt)
        continue
      }
      throw new GitHubError(describeError(res.status, await res.text()), res.status)
    }
  }
}

function describeError(status: number, body: string): string {
  let detail = ''
  try {
    const parsed = JSON.parse(body) as { message?: string; documentation_url?: string }
    detail = parsed.message ?? ''
  } catch {
    detail = body.trim().slice(0, 200)
  }
  if (status === 401) {
    return 'GitHub rejected the token (401). Set GITHUB_TOKEN or pass --token.'
  }
  if (status === 403 && /rate limit/i.test(detail)) {
    return `GitHub rate limit hit (403): ${detail}. Set GITHUB_TOKEN to raise it.`
  }
  if (status === 404) {
    return `Not found (404): check the repository name and that it is public${detail ? ` (${detail})` : ''}.`
  }
  return `GitHub API error ${status}${detail ? `: ${detail}` : ''}`
}
