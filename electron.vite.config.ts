import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { dependencyDirs, noticesFor, packageDirOf } from './scripts/third-party-notices.mjs'

// THE PRODUCTION PAGE'S CSP (0.12.0-rc.2). index.html carries the dev server's
// policy (its React refresh preamble is an inline script, its hot reload a WebSocket); the built
// page, loaded from a file where no response header can carry one, takes a stricter one: no
// inline script, no socket, no base or form targets. Each replacement must land, so a change to
// index.html's policy fails the build rather than shipping the dev policy.
const productionCsp = (): Plugin => ({
  name: 'production-csp',
  apply: 'build',
  transformIndexHtml(html, ctx) {
    // the window's page only: display.html (Display on other screens) is served over HTTP, where
    // the display server sends its own policy as a header
    if (!ctx.filename.endsWith('index.html')) return html
    const swaps: Array<[string, string]> = [
      ["script-src 'self' 'unsafe-inline';", "script-src 'self';"],
      ["connect-src 'self' ws:", "connect-src 'self'; base-uri 'none'; form-action 'none'"]
    ]
    return swaps.reduce((out, [from, to]) => {
      if (!out.includes(from)) throw new Error(`production-csp: index.html's policy lacks ${from}`)
      return out.replace(from, to)
    }, html)
  }
})

// THE THIRD-PARTY NOTICES (scripts/third-party-notices.mjs), written beside the built pages from
// the packages whose modules and fonts are in them, so none is missed when one is added
const thirdPartyNotices = (): Plugin => {
  const bundled = new Set<string>()
  const add = (id: string): void => {
    const dir = packageDirOf(id)
    if (dir != null) bundled.add(dir)
  }
  return {
    name: 'third-party-notices',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const part of Object.values(bundle))
        if (part.type === 'chunk') Object.keys(part.modules).forEach(add)
        else part.originalFileNames.forEach((f) => add(resolve('src/renderer', f)))
      const beside = dependencyDirs(resolve('.'))
      writeFileSync(
        resolve('out/THIRD-PARTY-NOTICES.txt'),
        noticesFor([...bundled, ...beside, resolve('node_modules/electron')])
      )
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { '@shared': resolve('src/shared') }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    // CommonJS: a sandboxed preload cannot be an ES module (the windows are sandboxed since
    // 0.10.0), and .cjs because the package is "type": "module"
    build: {
      rollupOptions: {
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    },
    resolve: {
      alias: { '@shared': resolve('src/shared') }
    }
  },
  renderer: {
    esbuild: { keepNames: true },
    resolve: {
      alias: {
        '@': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react(), tailwindcss(), productionCsp(), thirdPartyNotices()],
    // two pages: the app's windows (index.html) and Display on other screens (display.html)
    build: {
      // smaller for a tablet to fetch over Wi-Fi and for the window to read; names are kept, so an
      // error in the app's log still says where it came from
      minify: 'esbuild',
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          display: resolve('src/renderer/display.html')
        }
      }
    }
  }
})
