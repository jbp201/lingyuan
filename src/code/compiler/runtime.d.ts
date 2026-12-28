declare module 'virtual:lingyuan-compiler' {
  import type { CompilerOptions, Diagnostic } from 'typescript-browser'
  export {
    createSourceFile,
    createProgram,
    parseConfigFileTextToJson,
    flattenDiagnosticMessageText,
    getLineAndCharacterOfPosition,
  } from 'typescript-browser'
  export function compilerOptions(json: object, base: string, errors: Diagnostic[]): CompilerOptions
  export const libraryFiles: Record<string, string>
}
