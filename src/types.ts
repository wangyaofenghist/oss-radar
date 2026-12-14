export type RepoRef = { owner: string; repo: string }

export type IssueJson = {
  number: number
  title: string
  html_url: string
  created_at: string
  updated_at?: string
  comments: number
  labels: Array<{ name: string } | string>
  assignees?: Array<{ login: string } | null> | null
  user?: { login?: string } | null
  pull_request?: unknown
  state?: string
}

export type TimelineEvent = {
  event?: string
  created_at?: string
  source?: {
    type?: string
    issue?: {
      number?: number
      title?: string
      html_url?: string
      state?: string
      pull_request?: { merged_at?: string | null; url?: string } | null
    }
  }
}

export type LinkedPullRequest = {
  number: number
  url: string
  state: 'open' | 'closed'
  merged: boolean
  title?: string
}

/** none: nobody touched it; open-pr: a PR is in flight; merged-pr: fixed already;
 *  closed-pr-only: someone opened a PR but it was closed unmerged. */
export type ClaimState = 'none' | 'open-pr' | 'merged-pr' | 'closed-pr-only'

export type ScannedIssue = {
  number: number
  title: string
  url: string
  author?: string
  createdAt: string
  updatedAt?: string
  ageHours: number
  comments: number
  labels: string[]
  assignees: string[]
  claim: ClaimState
  linkedPrs: LinkedPullRequest[]
}

export type ScanResult = {
  repo: string
  scannedAt: string
  counts: { candidates: number; checked: number; unclaimed: number }
  issues: ScannedIssue[]
}
