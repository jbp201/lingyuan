export const mcpOperation = (name?: string) => typeof name === 'string' && name.startsWith('mcp__')
export const officialTools = { url: 'https://tonkenbyg.com/lingyuan/mcp', label: '灵元工具服务' } as const
