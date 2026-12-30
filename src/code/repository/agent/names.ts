export const repositoryActions = ['git_branch', 'git_index', 'git_commit'] as const
export const gitLocalOnly = (name?: string) => !!name && repositoryActions.some((value) => value === name)
export const repositoryReads = ['git_status', 'git_history', 'git_diff'] as const
