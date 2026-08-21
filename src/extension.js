const vscode = require('vscode')
const micromatch = require('micromatch')
const { join } = require('path')

let docs

function activate(context) {
  docs = vscode.workspace.textDocuments
  const editorsSub = vscode.window.onDidChangeVisibleTextEditors(editorsChanged)
  context.subscriptions.push(editorsSub)
}

function editorsChanged(editors) {
  const activeEditor = vscode.window.activeTextEditor
  if (editors.length > 0 && activeEditor) {
    const activeDoc = activeEditor.document
    // check if the activated document is newly opened
    const isNew = !docs.includes(activeDoc)
    docs = vscode.workspace.textDocuments
    if (isNew) return tryFoldingTarget(activeEditor)
  }
}

const validTargets = new Set([
  "All", "AllBlockComments", "AllMarkerRegions", "Level1", "Level2",
  "Level3", "Level4", "Level5", "Level6", "Level7", "Recursively"
])

function tryFoldingTarget(editor) {
  const { document: doc } = editor
  const config = vscode.workspace.getConfiguration('foldOnOpen', doc)
  const targets = config.get('targets') || []
  const regionMarks = config.get('regionMarks') || []
  // no folding targets or region marks means disabling the folding
  if (!(targets.length || regionMarks.length)) return
  const { uri } = doc
  let { fsPath: path } = uri
  const enable = getPathPatterns(config, 'enableFiles')
  // check if the folding is enabled only for some file patterns
  if (enable.length && !micromatch.isMatch(path, enable)) return
  const disable = getPathPatterns(config, 'disableFiles')
  // check if the folding is not disabled for this file
  if (disable.length && micromatch.isMatch(path, disable)) return
  for (const target of targets) {
    if (!target) throw new Error('Empty folding target detected.')
    if (!validTargets.has(target)) throw new Error(`'Invalid folding target: "${target}".`)
  }
  const foldTargets = () => targets.forEach(target =>
    vscode.commands.executeCommand(`editor.fold${target}`))
  if (regionMarks.length) {
    return foldMarkedRegions(editor, regionMarks).then(foldTargets)
  }
  foldTargets()
}

function foldMarkedRegions(editor, regionMarks) {
  const { document: doc, selections } = editor
  const regions = findMarkedRegions(doc, regionMarks).reverse()
  let folding = Promise.resolve()
  for (const { start, end } of regions) {
    folding = folding.then(() => {
      editor.selection = new vscode.Selection(
        start, 0, end, doc.lineAt(end).text.length)
      return vscode.commands.executeCommand(
        'editor.createFoldingRangeFromSelection')
    })
  }
  return folding.finally(() => { editor.selections = selections })
}

function findMarkedRegions(doc, regionMarks) {
  for (const regionMark of regionMarks) {
    if (!regionMark) throw new Error('Empty region mark detected.')
  }
  const stack = []
  const regions = []
  for (let line = 0; line < doc.lineCount; ++line) {
    const text = doc.lineAt(line).text
    if (/#endregion\s*(?:\*\/)?\s*$/.test(text)) {
      const start = stack.pop()
      if (start && regionMarks.includes(start.mark)) {
        regions.push({ start: start.line, end: line })
      }
      continue
    }
    const match = /#region(?:\s+(.*?))?\s*(?:\*\/)?\s*$/.exec(text)
    if (match) {
      stack.push({ line, mark: (match[1] || '').trim() })
    }
  }
  return regions.sort((first, second) => first.start - second.start)
}

function getPathPatterns(config, property) {
  let patterns = config.get(property) || []
  const { rootPath } = vscode.workspace
  return patterns.map(pattern => {
    if (!pattern) throw new Error('Empty file pattern detected.')
    // path starting with a directory name is relative to the project folder
    return pattern.startsWith('**') ? pattern : join(rootPath, pattern)
  })
}

function deactivate() {}

module.exports = { activate, deactivate }
