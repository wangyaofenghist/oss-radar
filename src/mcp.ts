import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { GitHubClient } from './github.js'
import { scanIssues, issueStatus } from './scan.js'

const VERSION = '0.1.0'

export function createRadarServer(client?: GitHubClient): McpServer {
  const server = new McpServer({ name: 'oss-radar', version: VERSION })
  const api = client ?? new GitHubClient()

  server.registerTool(
    'scan_unclaimed_issues',
    {
      title: 'Scan unclaimed open issues',
      description:
        'List open issues in a GitHub repository that no open or merged pull request references yet, so an agent does not race another contributor. Returns JSON.',
      inputSchema: {
        repo: z.string().describe('Repository as owner/name'),
        labels: z.array(z.string()).optional().describe('Only issues carrying all these labels'),
        max_age_hours: z
          .number()
          .positive()
          .optional()
          .describe('Only issues created within this many hours'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum issues to return (default 20)'),
        sort: z
          .enum(['newest', 'comments', 'updated'])
          .optional()
          .describe('Order before inspecting: newest, fewest comments, or recently updated')
      }
    },
    async (args) => {
      const result = await scanIssues({
        repo: args.repo,
        labels: args.labels,
        maxAgeHours: args.max_age_hours,
        limit: args.limit ?? 20,
        sort: args.sort,
        unclaimedOnly: true,
        client: api
      })
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result as unknown as Record<string, unknown>
      }
    }
  )

  server.registerTool(
    'issue_claim_status',
    {
      title: 'Check whether an issue is claimed',
      description:
        'Report whether a GitHub issue already has a pull request linked to it: none, an open PR, a merged PR, or only a closed unmerged PR. Returns JSON.',
      inputSchema: {
        repo: z.string().describe('Repository as owner/name'),
        number: z.number().int().positive().describe('Issue number')
      }
    },
    async (args) => {
      const issue = await issueStatus(args.repo, args.number, api)
      return {
        content: [{ type: 'text', text: JSON.stringify(issue, null, 2) }],
        structuredContent: issue as unknown as Record<string, unknown>
      }
    }
  )

  return server
}

export async function serveMcp(client?: GitHubClient): Promise<void> {
  const server = createRadarServer(client)
  const transport = new StdioServerTransport()
  await server.connect(transport)
}
