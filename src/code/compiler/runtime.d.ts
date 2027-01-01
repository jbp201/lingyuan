declare module 'virtual:lingyuan-compiler' {
  import type {
    CompilerOptions,
    Diagnostic,
    Program,
    SourceFile,
    Node,
    DefinitionInfoAndBoundSpan,
    ImplementationLocation,
    QuickInfo,
    RenameInfo,
    RenameLocation,
    NavigationTree,
    NavigateToItem,
    ReferencedSymbol,
    UserPreferences,
  } from 'typescript-browser'
  export {
    ScriptTarget,
    createSourceFile,
    createProgram,
    parseConfigFileTextToJson,
    flattenDiagnosticMessageText,
    isIdentifier,
    isCallExpression,
    isPrivateIdentifier,
    isImportSpecifier,
    isImportClause,
    isNamespaceImport,
  } from 'typescript-browser'
  export function compilerOptions(json: object, base: string, errors: Diagnostic[]): CompilerOptions
  export const libraryFiles: Record<string, string>
  export function getDefinitionAndBoundSpan(
    program: Program,
    file: SourceFile,
    position: number,
  ): DefinitionInfoAndBoundSpan | undefined
  export function getRenameInfo(
    program: Program,
    file: SourceFile,
    position: number,
    options: UserPreferences,
  ): RenameInfo
  export function getTouchingPropertyName(file: SourceFile, position: number): Node
  export function getTokenAtPosition(file: SourceFile, position: number): Node
  export function implementationsFor(
    program: Program,
    file: SourceFile,
    position: number,
  ): ImplementationLocation[] | undefined
  export function hintFor(
    program: Program,
    file: SourceFile,
    node: Node,
  ): (Pick<QuickInfo, 'displayParts' | 'documentation' | 'tags'> & { symbolKind: string }) | undefined
  export function isStringLiteralLike(node: Node): boolean
  export function outlineFor(file: SourceFile): NavigationTree
  export function symbolsFor(program: Program, query: string, limit: number): NavigateToItem[]
  export function referencesFor(
    program: Program,
    file: SourceFile,
    position: number,
  ): ReferencedSymbol[] | undefined
  export function renameFor(
    program: Program,
    file: SourceFile,
    position: number,
    keepAliases: boolean,
  ): RenameLocation[] | undefined
  export function identifierName(text: string): boolean
}
