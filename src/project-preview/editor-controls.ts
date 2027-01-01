import { EditorView, keymap } from '@codemirror/view'

// Use the commands already registered by the workbench's basicSetup. A tap
// invokes that editor's command, never a global shortcut or an operating
// system key event.
export function editorControl(host: HTMLElement | null, key: 'Mod-f' | 'Mod-Alt-g') {
  const node = host?.querySelector<HTMLElement>('.lyc-editor .cm-content')
  const view = node && EditorView.findFromDOM(node)
  if (!view) return false
  for (const group of view.state.facet(keymap)) {
    const command = group.find((entry) => entry.key === key)?.run
    if (command?.(view)) return true
  }
  return false
}

export const singleFile = {
  phrases: {
    Find: '查找',
    Replace: '替换为',
    next: '下一处',
    previous: '上一处',
    all: '选中全部',
    'match case': '区分大小写',
    regexp: '正则',
    'by word': '全词',
    replace: '替换',
    'replace all': '全部替换',
    close: '关闭',
    'Go to line': '定位行号',
    go: '定位',
    'current match': '当前匹配',
    'on line': '所在行',
    'replaced match on line $': '已替换第 $ 行的匹配项',
    'replaced $ matches': '已替换 $ 处',
    Completions: '补全建议',
    'Control character': '控制字符',
  },
}
