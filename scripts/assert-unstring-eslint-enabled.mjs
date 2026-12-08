// @ts-check
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import tseslint from 'typescript-eslint'

/** @type {(code: string, options?: Record<string, unknown>) => { ast?: { comments?: Array<{ value: string }> } }} */
const parseForESLint = /** @type {any} */ (tseslint.parser.parseForESLint)

/** @param {string} directory */
export async function checkDirectory(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filePath = join(directory, entry.name)
    if (entry.isDirectory()) {
      await checkDirectory(filePath)
    } else if (entry.isFile() && /\.(?:js|jsx|mjs)$/.test(entry.name)) {
      const source = await readFile(filePath, 'utf8')
      const { ast } = parseForESLint(source, {
        filePath,
        sourceType: 'module',
        comment: true,
      })
      for (const comment of ast?.comments ?? []) {
        if (/^eslint\s+/.test(comment.value.trim())) {
          throw new Error(`${filePath}: inline ESLint rule configuration is forbidden; configure rules in eslint.config.mjs`)
        }
        const directive = comment.value.trim().match(/^eslint-disable(?:-next-line|-line)?\b([\s\S]*)/)
        if (!directive) continue
        const rules = directive[1].split(/\s--(?:\s|$)/, 1)[0].replace(/^\s*\*\s*/gm, '').trim()
        if (!rules) {
          throw new Error(`${filePath}: bare ESLint disable directives also silence unstring/closed-set-literal; name the specific rule if a suppression is genuinely needed`)
        }
        if (/(?:^|[\s,])unstring\/closed-set-literal(?:$|[\s,])/.test(rules)) {
          throw new Error(`${filePath}: disabling unstring/closed-set-literal is forbidden; remove the directive`)
        }
        if (!/\s--\s+\S/.test(directive[1])) {
          throw new Error(`${filePath}: ESLint disable directives require a -- reason`)
        }
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await checkDirectory(fileURLToPath(new URL('../src/', import.meta.url)))
  await checkDirectory(fileURLToPath(new URL('../scripts/', import.meta.url)))
}
