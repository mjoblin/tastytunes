import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dependencyDirs, noticesFor, packageDirOf } from './third-party-notices.mjs'

/** A folder of packages: each path under it with its package.json and other files. */
const tree = (packages) => {
  const root = mkdtempSync(join(tmpdir(), 'tt-notices-'))
  for (const [at, { json, files = {} }] of Object.entries(packages)) {
    mkdirSync(join(root, at), { recursive: true })
    writeFileSync(join(root, at, 'package.json'), JSON.stringify(json))
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, at, name), text)
  }
  return root
}

describe('the third-party notices', () => {
  it("finds a bundled module's package, a scoped one's and a nested one's", () => {
    expect(packageDirOf('/app/node_modules/react/cjs/react.js')).toBe('/app/node_modules/react')
    expect(packageDirOf('\0/app/node_modules/@dnd-kit/core/dist/core.js?commonjs-module')).toBe(
      '/app/node_modules/@dnd-kit/core'
    )
    expect(packageDirOf('/app/node_modules/a/node_modules/b/index.js')).toBe(
      '/app/node_modules/a/node_modules/b'
    )
    expect(packageDirOf('/app/src/renderer/src/main.tsx')).toBeNull()
  })

  it("finds a font's package by its path on Windows", () => {
    expect(packageDirOf('D:\\app\\node_modules\\@fontsource\\serif\\files\\serif.woff2')).toBe(
      'D:/app/node_modules/@fontsource/serif'
    )
  })

  it('follows dependencies to theirs, the nearest copy of each', () => {
    const root = tree({
      '.': { json: { name: 'app', dependencies: { a: '1', b: '1' }, devDependencies: { d: '1' } } },
      'node_modules/a': { json: { name: 'a', version: '1.0.0', dependencies: { b: '2' } } },
      'node_modules/a/node_modules/b': { json: { name: 'b', version: '2.0.0' } },
      'node_modules/b': { json: { name: 'b', version: '1.0.0', dependencies: { a: '1' } } },
      'node_modules/d': { json: { name: 'd', version: '1.0.0' } }
    })
    const under = dependencyDirs(root).map((d) => d.slice(root.length).replaceAll('\\', '/'))
    expect(under.sort()).toEqual([
      '/node_modules/a',
      '/node_modules/a/node_modules/b',
      '/node_modules/b'
    ])
  })

  it('gives each package once, its license in its own words, or the one it names', () => {
    const root = tree({
      'node_modules/a': {
        json: { name: 'a', version: '1.0.0', license: 'MIT', homepage: 'https://a.example' },
        files: { LICENSE: 'Copyright A\n\nPermission is hereby granted', 'readme.md': 'not this' }
      },
      'node_modules/b': { json: { name: 'b', version: '2.0.0', license: 'ISC' } }
    })
    const a = join(root, 'node_modules/a')
    const text = noticesFor([join(root, 'node_modules/b'), a, a])
    expect(text.match(/^a 1\.0\.0$/gm)).toHaveLength(1)
    expect(text).toContain('Permission is hereby granted')
    expect(text).toContain('b 2.0.0\nLicense: ISC')
    expect(text).not.toContain('not this')
    expect(text.indexOf('a 1.0.0')).toBeLessThan(text.indexOf('b 2.0.0'))
  })
})
