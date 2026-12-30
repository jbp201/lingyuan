import { ensureState, gitState, type GitState } from '../git-index'
import type { Repository } from '../git-policy'
import { validOid } from '../git'

/** This part of the policy applies to both a fetched tracking ref and a
 * local worktree. No network configuration or credentials are needed. */
export async function checkAdvancePolicy(repo: Repository) {
  const present = async (args: string[]) =>
    (
      await repo.run(['config', '--includes', ...args], {
        optional: true,
        effective: true,
        presenceOnly: true,
      })
    ).length > 0
  if (
    (await present(['--get-regexp', '^merge\\.(verifysignatures|autostash)$', '!^(no|off|false|0)$'])) ||
    (await present(['--get-all', 'branch.' + repo.branch + '.mergeoptions']))
  )
    throw Error('此分支有额外合并策略，请在原有 Git 工具中继续。')
}

/** Both flows pin a commit, recheck the reviewed index and use Git's own
 * non-forcing move. No pull, cleanup, stash or recursive submodule update. */
export async function fastForward(repo: Repository, before: GitState, head: string, valid: () => void) {
  if (!validOid(head) || !before.head || !before.ref) throw Error('请重新核对快进的起点和目标。')
  ensureState(before, await gitState(repo, true))
  valid()
  await repo
    .run(
      [
        '-c',
        'submodule.recurse=false',
        'merge',
        '--ff-only',
        '--no-overwrite-ignore',
        '--no-autostash',
        '--no-stat',
        '--no-edit',
        '--quiet',
        head,
      ],
      { beforeSpawn: valid },
    )
    .catch(() => {
      throw Error('Git 未能确认快进。请检查文件冲突与本机策略，刷新后核对实际状态。')
    })
  const after = await gitState(repo, true)
  if (after.location !== before.location || after.ref !== before.ref || after.head !== head)
    throw Error('快进后分支状态又发生变化，请刷新并核对已打开的文件。')
}
