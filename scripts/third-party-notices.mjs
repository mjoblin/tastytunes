/**
 * THE THIRD-PARTY NOTICES (0.19.0). The installers carry other people's work, and its licenses ask
 * that their words come with it. Every build of the window writes them to out/ (the plugin in
 * electron.vite.config.ts), read from what that build really holds: the packages whose modules went
 * into the pages, the ones the app loads beside them (package.json's dependencies and theirs), and
 * Electron itself. electron-builder puts the file, with the app's own LICENSE, in the app's
 * resources.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const LICENSE_FILE = /^(licen[sc]e|copying|notice|ofl)([.-].*)?$/i

/** The package folder a module's file is in, or null for a file of the app's own. Vite names a
 *  module with forward slashes everywhere, but a font or picture comes by its own path, which has
 *  backslashes on Windows. */
export function packageDirOf(id) {
  const file = id.replace(/^\0/, '').split('?')[0].replaceAll('\\', '/')
  const at = file.lastIndexOf('/node_modules/')
  if (at < 0) return null
  const [first, second] = file.slice(at + '/node_modules/'.length).split('/')
  return file.slice(0, at) + '/node_modules/' + (first.startsWith('@') ? `${first}/${second}` : first)
}

const packageOf = (dir) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))

/** Where a package's dependency is, looked for as Node does. */
function resolveFrom(dir, name) {
  for (let at = dir; ; at = dirname(at)) {
    const here = join(at, 'node_modules', name)
    if (existsSync(join(here, 'package.json'))) return here
    if (dirname(at) === at) return null
  }
}

/** The folders of a package's dependencies and theirs. */
export function dependencyDirs(root) {
  const found = new Set()
  const walk = (dir) => {
    const { dependencies = {}, optionalDependencies = {} } = packageOf(dir)
    for (const name of Object.keys({ ...dependencies, ...optionalDependencies })) {
      const at = resolveFrom(dir, name)
      if (at == null || found.has(at)) continue
      found.add(at)
      walk(at)
    }
  }
  walk(root)
  return [...found]
}

const INTRO = `TastyTunes is free software under the GNU General Public License, version 3 (LICENSE.txt, beside
this file). It is made with the work of others, listed here with their licenses.

Electron carries Chromium and other software of its own, whose notices are in
LICENSES.chromium.html, in every Electron release: https://github.com/electron/electron/releases
`

/** The notices' text for these package folders, by name; a package with no license file is listed
 *  with the license it names. */
export function noticesFor(dirs) {
  const seen = new Map()
  for (const dir of dirs) {
    const { name, version, license, homepage, repository } = packageOf(dir)
    if (!name || seen.has(`${name} ${version}`)) continue
    const texts = readdirSync(dir)
      .filter((f) => LICENSE_FILE.test(f))
      .sort()
      .map((f) => readFileSync(join(dir, f), 'utf8').trim())
    const from = homepage ?? (typeof repository === 'string' ? repository : repository?.url)
    seen.set(
      `${name} ${version}`,
      [`${name} ${version}`, `License: ${license ?? 'see below'}`, ...(from ? [from] : []), '', ...texts]
        .join('\n')
        .trim()
    )
  }
  const rule = '-'.repeat(80)
  const entries = [...seen].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([, text]) => text)
  return [INTRO, ...entries].join(`\n${rule}\n\n`).replace(/\r\n/g, '\n') + '\n'
}
