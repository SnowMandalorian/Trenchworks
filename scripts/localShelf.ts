import { createReadStream, readFileSync, stat } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// Only the local preview can read the optional sibling collection.
// Nothing from the mount is copied into dist or resolved by the client build.
export function localShelf(): Plugin {
  return {
    name: 'trenchworks-local-shelf',
    configurePreviewServer(server) {
      const root = resolve(process.env.TRENCHWORKS_SHELF || '../Iron Foundry Library/Eva')
      const catalog = resolve(root, 'shelf.json')
      const keys = new Map<string, boolean>()
      try {
        const rows = JSON.parse(readFileSync(catalog, 'utf8'))
        for (const row of rows) {
          if (!/^[a-f0-9]{64}$/.test(row.hash)) throw Error('Invalid shelf key')
          keys.set(row.hash, !!row.thumb)
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
          server.config.logger.warn('Local shelf unavailable. Check shelf.json.')
        return
      }
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] || ''
        if (!url.startsWith('/field-')) return next()
        const reject = () => { res.statusCode = 404; res.end() }
        if (req.socket.remoteAddress !== '127.0.0.1' ||
            req.headers.host !== '127.0.0.1:' + req.socket.localPort ||
            req.headers['sec-fetch-site'] !== 'same-origin' ||
            !['GET', 'HEAD'].includes(req.method || '')) return reject()
        let file: string
        let type = 'application/octet-stream'
        if (url === '/field-shelf.json') {
          file = catalog
          type = 'application/json'
        } else if (url === '/field-example.field') file = resolve(root, 'Trench network.field')
        else {
          const match = /^\/field-(thumb|source)\/([a-f0-9]{64})\.(png|stl)$/.exec(url)
          if (!match || !keys.has(match[2])) return reject()
          const [, kind, hash, ext] = match
          if (kind === 'thumb' && ext === 'png') {
            type = 'image/png'
            file = resolve(root, 'thumb', hash + '.png')
          } else if (kind === 'source' && ext === 'stl')
            file = resolve(root, keys.get(hash) ? 'models' : '../Warhammer/meshes', hash + '.stl')
          else return reject()
        }
        stat(file, (err, info) => {
          if (err || !info.isFile()) return reject()
          res.writeHead(200, {
            'Content-Type': type, 'Content-Length': info.size,
            'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, no-store',
          })
          if (req.method === 'HEAD') return res.end()
          const stream = createReadStream(file)
          res.once('close', () => stream.destroy())
          stream.on('error', () => res.destroy()).pipe(res)
        })
      })
    },
  }
}
