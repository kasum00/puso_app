// Test-only Jest transformer: compiles ESM-only dependencies (currently `jose`) to CommonJS so
// Jest's CommonJS module runtime can load them. Production code loads `jose` through Node's
// native require(esm) and never uses this file.
const ts = require('typescript')

module.exports = {
  process(sourceText, sourcePath) {
    const out = ts.transpileModule(sourceText, {
      fileName: sourcePath,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, allowJs: true, sourceMap: false },
    })
    return { code: out.outputText }
  },
}
