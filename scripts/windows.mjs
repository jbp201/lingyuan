import { readFile, writeFile, cp, mkdtempDisposable, stat, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import builder from 'electron-builder'
import { addGitRuntime } from './windows-git.mjs'

const { Platform, Arch, build } = builder
const root = resolve('.')
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const version = process.env.LINGYUAN_VERSION || manifest.version
if (!/^\d+\.\d+\.\d+(?:-(?:beta|rc|preview)\.\d+)?$/.test(version))
  throw Error('Use a semantic release version')
const electronVersion = manifest.devDependencies.electron
// Electron installs its binary on first use. A fresh checkout can go straight to build:win.
const executable = createRequire(import.meta.url)('electron')
const runtime = dirname(executable)
await stat(join(runtime, 'electron.exe'))
const runtimeVersion = (await readFile(join(runtime, 'version'), 'utf8')).replace(/^v/, '').trim()
if (runtimeVersion !== electronVersion) throw Error('Check the installed Electron version')
const terminalAssets = ['terminal.html', 'surface.cjs', 'surface.css', 'THIRD-PARTY.txt'].map(
  (name) => 'build/terminal/view/' + name,
)
for (const path of [
  'build/app.cjs',
  'build/preload.cjs',
  'build/computer/lingyuan-window.exe',
  'build/terminal/lingyuan-terminal.exe',
  ...terminalAssets,
  'dist/index.html',
  'dist/licenses/components.txt',
  'resources/lingyuan.ico',
]) {
  await stat(path)
}
// Only the newly created copy belongs to this build. Keep release outputs
// and previous builds outside its lifetime, including on a failed build.
await using packageCopy = await mkdtempDisposable(join(tmpdir(), 'lingyuan-win-'))
const stage = packageCopy.path
for (const file of [
  'build/app.cjs',
  'build/preload.cjs',
  'build/ocr',
  ...terminalAssets,
  'dist',
  'resources/lingyuan.png',
  'resources/lingyuan.ico',
  'LICENSE',
]) {
  await cp(resolve(root, file), resolve(stage, file), { recursive: true })
}
const { name, description, author, license, main } = manifest
await writeFile(
  join(stage, 'package.json'),
  JSON.stringify({ name, version, description, author, license, main, private: true }, null, 2),
)
const output = resolve(root, 'release', version)
const unpack = process.argv.includes('--dir')
const files = await build({
  projectDir: stage,
  publish: 'never',
  targets: Platform.WINDOWS.createTarget(unpack ? 'dir' : 'nsis', Arch.x64),
  config: {
    appId: 'com.lingyuan.workbench',
    productName: '灵元',
    executableName: 'Lingyuan',
    copyright: 'Copyright © 2026 Lingyuan contributors',
    asar: true,
    compression: 'normal',
    directories: { output, buildResources: join(stage, 'resources') },
    extraResources: [
      { from: resolve(root, 'build/computer/lingyuan-window.exe'), to: 'lingyuan-window.exe' },
      { from: resolve(root, 'build/terminal/lingyuan-terminal.exe'), to: 'lingyuan-terminal.exe' },
    ],
    files: [
      'build/**',
      'dist/**',
      'resources/lingyuan.png',
      'resources/lingyuan.ico',
      'LICENSE',
      'package.json',
    ],
    npmRebuild: false,
    afterPack: async ({ appOutDir }) => {
      const helper = await stat(join(appOutDir, 'resources', 'lingyuan-window.exe'))
      if (!helper.isFile() || helper.size < 4096) throw Error('Missing Windows UI Automation helper')
      const terminal = await stat(join(appOutDir, 'resources', 'lingyuan-terminal.exe'))
      if (!terminal.isFile() || terminal.size < 4096) throw Error('Missing Windows terminal helper')
      await addGitRuntime(appOutDir)
      const handoff = join(appOutDir, 'resources', 'default_app.asar')
      await unlink(handoff).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
    },
    electronVersion,
    electronDist: runtime,
    electronLanguages: ['zh-CN', 'zh-TW', 'en-US'],
    win: {
      icon: 'resources/lingyuan.ico',
      artifactName: 'Lingyuan-' + version + '-Windows-x64.exe',
      requestedExecutionLevel: 'asInvoker',
      target: 'nsis',
    },
    nsis: {
      include: join(root, 'scripts', 'workbench-open.nsh'),
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      shortcutName: '灵元',
      createStartMenuShortcut: true,
      differentialPackage: true,
      deleteAppDataOnUninstall: false,
      runAfterFinish: true,
      installerIcon: 'resources/lingyuan.ico',
      uninstallerIcon: 'resources/lingyuan.ico',
      installerLanguages: ['zh_CN', 'en_US'],
      language: '2052',
    },
  },
})
console.log('Prepared Windows ' + version, files.length, 'outputs')
