import { useState } from 'react'
import { verifyStl } from '../geometry/binaryStl'

const tiles = [
  { id: 'sl-tile-timber', name: 'The Sapper’s Line', description: 'Timber-reinforced trench' },
  { id: 'sl-tile-iron', name: 'The Iron Drain', description: 'Corrugated iron trench' },
  { id: 'sl-tile-breach', name: 'Shellfall Passage', description: 'Shell-damaged trench' },
  { id: 'sl-tile-dugout', name: 'The Dugout Watch', description: 'Fortified dugout trench' },
]
const meshes = import.meta.glob<string>('../assets/siege-lines-tiles/*.stl', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
})
const previews = import.meta.glob<string>('../assets/siege-lines-tiles/*.png', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
})
const artifact =
  'https://github.com/SnowMandalorian/Trenchworks/actions/runs/48822403729/artifacts/16542403475'

export function CompleteTileLibrary() {
  const [busy, setBusy] = useState<string | null>(null),
    [error, setError] = useState('')
  async function download(id: string, url: string) {
    setBusy(id)
    setError('')
    try {
      const response = await fetch(url)
      if (!response.ok) throw Error('Tile file is unavailable.')
      const data = await response.arrayBuffer()
      verifyStl(data)
      const link = document.createElement('a')
      const objectUrl = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
      link.href = objectUrl
      link.download = id + '.stl'
      link.click()
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30000)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tile download failed.')
    } finally {
      setBusy(null)
    }
  }
  return (
    <details className="siege-collection">
      <summary>Complete terrain tiles · Siege Lines</summary>
      <p>
        Four original 120 × 120 mm stock Straight tiles. Computationally validated STL candidates;
        slicer and physical fit checks pending. Download at stock scale. These complete tiles are
        separate from editable procedural tiles and must not be imported as props.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
        {tiles.map((tile) => {
          const root = '../assets/siege-lines-tiles/' + tile.id
          const url = meshes[root + '.stl'],
            preview = previews[root + '.png']
          return (
            <div
              key={tile.id}
              style={{
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                padding: 6,
                border: '1px solid #7775',
                borderRadius: 6,
              }}
            >
              {preview && (
                <img
                  src={preview}
                  loading="lazy"
                  alt={tile.name + ' actual STL render'}
                  style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover', borderRadius: 4 }}
                />
              )}
              <strong>{tile.name}</strong>
              <small>{tile.description}</small>
              <small>120 × 120 mm</small>
              {url ? (
                <button
                  className="rotate-tile"
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void download(tile.id, url)}
                >
                  {busy === tile.id ? 'Checking…' : 'Download STL'}
                </button>
              ) : (
                <a href={artifact} target="_blank" rel="noreferrer">
                  Download pack
                </a>
              )}
            </div>
          )
        })}
      </div>
      {error && <p role="alert">{error}</p>}
      <p>
        <a
          href="https://github.com/SnowMandalorian/Trenchworks/blob/main/docs/SIEGE_LINES_PRODUCTION.md"
          target="_blank"
          rel="noreferrer"
        >
          Qualification and print limitations
        </a>
      </p>
    </details>
  )
}
