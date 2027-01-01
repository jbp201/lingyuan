import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'

const id = 'virtual:lingyuan-compiler'
const version = '6.0.3'
const root = dirname(createRequire(import.meta.url).resolve('typescript-browser/package.json'))
const read = (file: string) => readFile(join(root, file), 'utf8')

async function buildCompiler() {
  const pkg = JSON.parse(await read('package.json'))
  const source = (await read('lib/typescript.js')).replace(/\r\n/g, '\n')
  const header = source.indexOf('var ts = {};')
  const helpers = source.indexOf('var __defProp')
  const exports = source.indexOf('// src/typescript/typescript.ts')
  const compiler = source.indexOf('// src/compiler/corePublic.ts')
  const system = source.indexOf('var sys = (() => {')
  const path = source.indexOf('// src/compiler/path.ts')
  const services = source.indexOf('// src/services/types.ts')
  const server = source.indexOf('// src/server/_namespaces/ts.ts')
  const sections = [header, helpers, exports, compiler, system, path, services, server]
  if (pkg.version !== version || sections.some((at, i) => at < 0 || (i > 0 && at <= sections[i - 1])))
    throw new Error('TypeScript 编译器版本已变，请核对浏览器构建适配。')

  // Keep only the compiler and language services. No CommonJS entry, Node
  // adapter, installer, plugin loader or tsserver is exposed in the worker.
  const core = [
    source.slice(0, header),
    source.slice(helpers, exports),
    source.slice(compiler, system),
    'var sys = void 0;',
    source.slice(path, server),
  ]
    .join('\n')
    .replace('require("perf_hooks")', '({ performance: globalThis.performance })')
    .replace('fs = require("fs");', 'throw new Error("File tracing is unavailable in this worker.");')
  const declarations: Record<string, string> = {}
  async function include(name: string) {
    const file = 'lib.' + name.toLowerCase() + '.d.ts'
    if (file in declarations) return
    const text = await read('lib/' + file)
    declarations[file] = text
    for (const match of text.matchAll(/<reference lib="([\w.]+)"/g)) await include(match[1])
  }
  for (const lib of ['es2022', 'dom', 'dom.iterable']) await include(lib)
  const messages = await read('lib/zh-cn/diagnosticMessages.generated.json')
  return [
    '/*! Microsoft TypeScript 6.0.3, Apache-2.0. Lingyuan browser adaptation removes the Node host and server. See licenses/typescript/. */',
    core,
    'setLocalizedDiagnosticMessages(' + messages + ');',
    'export const libraryFiles = ' + JSON.stringify(declarations) + ';',
    'export function compilerOptions(json, base, errors){ return convertCompilerOptionsFromJsonWorker(json,base,errors); }',
    'export {createSourceFile, createProgram, parseConfigFileTextToJson, flattenDiagnosticMessageText};',
    // Use the same Program and resolution cache as diagnostics. These are the
    // pinned version's language service operations, without a second host.
    `export { ScriptTarget, getDefinitionAndBoundSpan, getRenameInfo, getTouchingPropertyName,
        getTokenAtPosition, isIdentifier, isPrivateIdentifier, isStringLiteralLike, isCallExpression,
        isImportSpecifier, isImportClause, isNamespaceImport };
      export function outlineFor(file) {
        return getNavigationTree(file, NoopCancellationToken);
      }
      export function symbolsFor(program, query, limit) {
        return getNavigateToItems(program.getSourceFiles(),program.getTypeChecker(),NoopCancellationToken,query,limit,false,true,program);
      }
      function projectFilesForSymbols(program) {
        return program.getSourceFiles().filter(source=>!program.isSourceFileDefaultLibrary(source));
      }
      export function referencesFor(program,file,position) {
        return findReferencedSymbols(program,NoopCancellationToken,projectFilesForSymbols(program),file,position);
      }
      function implementationSite(file,position) {
        if (!file||file.isDeclarationFile)return false;
        // The implementation traversal follows intermediate aliases and
        // declarations. They lead to implementations but aren't bodies.
        for (let at=getTokenAtPosition(file,position);at&&at!==file;at=at.parent) {
          if ((at.flags & NodeFlags.Ambient) || isImportDeclaration(at)||isImportEqualsDeclaration(at)||
              isExportDeclaration(at)||isTypeAliasDeclaration(at)||isInterfaceDeclaration(at)||isTypeLiteralNode(at))
            return false;
          if (isFunctionLike(at))return !!at.body;
          if (isPropertyDeclaration(at)||isClassLike(at))return !hasSyntacticModifier(at,ModifierFlags.Abstract);
        }
        return true;
      }
      export function implementationsFor(program,file,position) {
        const rows=getImplementationsAtPosition(program,NoopCancellationToken,projectFilesForSymbols(program),file,position);
        return rows?.filter(row=>implementationSite(program.getSourceFile(row.fileName),row.textSpan.start));
      }
      export function hintFor(program,file,node) {
        const checker=program.getTypeChecker();
        const symbol=getSymbolAtLocationForQuickInfo(node,checker);
        if (!symbol||checker.isUnknownSymbol(symbol))return;
        if ((symbol.flags & SymbolFlags.Alias) && checker.isUnknownSymbol(checker.getAliasedSymbol(symbol)))return;
        return getSymbolDisplayPartsDocumentationAndSymbolKind(checker,symbol,file,getContainerNode(node),node,
          undefined,undefined,4096);
      }
      export function renameFor(program,file,position,keepAliases) {
        const node=getAdjustedRenameLocation(getTouchingPropertyName(file,position));
        if(!nodeIsEligibleForRename(node))return;
        const files=projectFilesForSymbols(program);
        const options={use:FindReferencesUse.Rename,findInStrings:false,findInComments:false,
          providePrefixAndSuffixTextForRename:keepAliases};
        const quote=getQuotePreference(file,emptyOptions);
        return findReferenceOrRenameEntries(program,NoopCancellationToken,files,node,position,options,
          (entry,original,checker)=>{
            // Follow direct imports/re-exports on request, but always preserve
            // shorthand object properties and destructuring via TS's own edits.
            const parent=entry.node?.parent;
            const decorate=keepAliases || !parent || (!isImportSpecifier(parent) && !isExportSpecifier(parent));
            return toRenameLocation(entry,original,checker,decorate,quote);
          });
      }
      export function identifierName(text) {
        const token=stringToToken(text);
        return isIdentifierText(text,ScriptTarget.ESNext) &&
          (token===undefined || (token>SyntaxKind.LastFutureReservedWord && token!==SyntaxKind.AwaitKeyword));
      }`,
  ].join('\n')
}

export function compilerAssets(): Plugin {
  let worker = false
  return {
    name: 'lingyuan-offline-compiler',
    configResolved(config) {
      worker = config.isWorker
    },
    resolveId(name) {
      return name === id ? '\0' + id : null
    },
    async load(name) {
      return name === '\0' + id ? { code: await buildCompiler(), map: null } : null
    },
    async generateBundle() {
      if (worker) return
      for (const file of ['LICENSE.txt', 'ThirdPartyNoticeText.txt']) {
        this.emitFile({ type: 'asset', fileName: 'licenses/typescript/' + file, source: await read(file) })
      }
      this.emitFile({
        type: 'asset',
        fileName: 'licenses/typescript/CHANGES.txt',
        source: [
          'Microsoft TypeScript ' + version,
          'https://www.npmjs.com/package/typescript/v/' + version,
          'Modified by Lingyuan: omitted CommonJS entry, Node host adapter, installer and tsserver.',
          'Exposed compiler and symbol operations as ESM using one in-memory program.',
          'Included ES2022 and DOM declaration graph with Chinese diagnostics.',
        ].join('\n'),
      })
    },
  }
}
