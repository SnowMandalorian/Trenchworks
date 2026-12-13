import { useEffect, useRef, useState } from 'react'
import type { Card } from '../model'
import { DENSE_BYTES, DENSE_FACES } from '../../foundry/dense'

export async function fetchOriginal(card: Card, signal: AbortSignal) {
  const response = await fetch('/field-source/' + card.hash + '.stl', { signal })
  if (!response.ok) throw Error('Missing shelf original. Restore it or choose the STL manually.')
  const blob = await response.blob()
  if (blob.size !== card.size) throw Error('Shelf file size changed. Check the original.')
  return new File([blob], card.file)
}

export function Shelf({ rows, place }: { rows: Card[]; place: (card: Card) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, search] = useState('')
  const [category, filter] = useState('')
  const [scope, setScope] = useState('ready')
  const [page, turn] = useState(0)
  const [archive, index] = useState<Record<string, string>[]>([])
  useEffect(() => {
    fetch('/field-archive.json')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) index(data)
      })
      .catch(() => {})
  }, [])
  const listings = scope === 'archive'
  const sources = listings
    ? archive.filter(
        (r) =>
          (!category || category === r.collection) &&
          Object.values(r).join(' ').toLowerCase().includes(query.trim().toLowerCase()),
      )
    : []
  const matches = listings
    ? []
    : rows.filter(
        (c) =>
          (!category || category === c.category) &&
          (scope === 'all' ||
            (scope === 'dense' ? c.dense : scope === 'ready' ? c.allowed : c.thumb)) &&
          [c.title, c.file, c.category, c.creator, c.hash, ...(c.tags ?? [])]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase().trim()),
      )
  const size = 24,
    count = listings ? sources.length : matches.length
  return (
    <>
      <button
        className="browse accent"
        disabled={!rows.length}
        onClick={() => dialog.current?.showModal()}
      >
        Browse terrain · {rows.length.toLocaleString()} models
      </button>
      <dialog ref={dialog} aria-label="Terrain library" className="library">
        <div className="searchbar">
          <h2>Terrain library</h2>
          <input
            type="search"
            placeholder="Name, artist, category or SHA-256"
            value={query}
            onChange={(e) => {
              turn(0)
              search(e.target.value)
            }}
          />
          <select
            aria-label="Category"
            value={category}
            onChange={(e) => {
              turn(0)
              filter(e.target.value)
            }}
          >
            <option value="">All categories</option>
            {[...new Set(listings ? archive.map((r) => r.collection) : rows.map((c) => c.category))]
              .sort()
              .map((s) => (
                <option key={s}>{s}</option>
              ))}
          </select>
          <select
            aria-label="Availability"
            value={scope}
            onChange={(e) => {
              turn(0)
              filter('')
              setScope(e.target.value)
            }}
          >
            <option value="ready">Edit permitted</option>
            <option value="pictures">With previews</option>
            <option value="dense">Dense models</option>
            <option value="all">All local files</option>
            {archive.length > 0 && (
              <option value="archive">Black Archive · {archive.length} listings</option>
            )}
          </select>
          <button onClick={() => dialog.current?.close()}>Close</button>
        </div>
        <section>
          <button disabled={!page} onClick={() => turn(page - 1)}>
            Previous
          </button>
          {count} matches · Page {page + 1} / {Math.max(1, Math.ceil(count / size))}
          <button disabled={(page + 1) * size >= count} onClick={() => turn(page + 1)}>
            Next
          </button>
          <small>
            {listings
              ? 'Archive records only. Placement requires an exact local match. Verify terms before use.'
              : 'STL units assumed mm. Compare height with a 32 mm miniature. Each export is checked separately.'}
          </small>
        </section>
        <div className="gallery" key={page + query + category + scope}>
          {sources.slice(page * size, (page + 1) * size).map((r) => {
            const c = rows.find((row) => row.hash === r.sha256)
            return (
              <div style={{ padding: 14 }} key={r.id}>
                <small>
                  {r.id} · {r.collection}
                </small>
                <h2>{r.name}</h2>
                <p>
                  {r.creator} · {r.format} · {r.price}
                </p>
                <p>{r.licence || 'Unverified rights'}</p>
                <p>Archive status · {r.download_status.replaceAll('_', ' ')}</p>
                {/^https?:\/\//.test(r.url) && (
                  <p>
                    <a href={r.url} target="_blank" rel="noreferrer">
                      Source ↗
                    </a>
                  </p>
                )}
                {c ? (
                  <button
                    onClick={() => {
                      dialog.current?.close()
                      place(c)
                    }}
                  >
                    {c.allowed ? 'Place' : 'Inspect'} local match
                  </button>
                ) : (
                  <small>No matching local STL</small>
                )}
              </div>
            )
          })}
          {matches.slice(page * size, page * size + size).map((c) => {
            const faces = (c.size - 84) / 50
            const ok =
              c.size <= DENSE_BYTES && Number.isInteger(faces) && faces > 0 && faces <= DENSE_FACES
            return (
              <div key={c.hash}>
                <button
                  data-hash={c.hash}
                  disabled={!ok}
                  onClick={() => {
                    dialog.current?.close()
                    place(c)
                  }}
                >
                  {c.thumb ? (
                    <img src={'/field-thumb/' + c.hash + '.png'} loading="lazy" alt="" />
                  ) : (
                    <div className="plain">STL · inspect in 3D</div>
                  )}
                  <strong>{c.title}</strong>
                  <span>
                    {c.mm.map((n) => n.toFixed(1)).join(' × ')} mm · {(c.mm[2] / 32).toFixed(1)}× 32
                    mm tall
                  </span>
                  <span>
                    {c.creator || 'Local file'} · {c.category}
                  </span>
                  <span>
                    {!ok ? 'Check format or size' : c.allowed ? 'Place' : 'Preview only'} ·{' '}
                    {c.size > 60 * 1024 ** 2
                      ? 'Above native limit'
                      : c.dense
                        ? 'Dense'
                        : 'Standard'}
                  </span>
                </button>
                <details>
                  <summary>{c.licence || 'Check rights'} · Source</summary>
                  {c.file} · {c.reason || 'Unverified terms'}
                  <br />
                  {c.licence_notes || c.terms}
                  {c.sourceUrl && /^https?:\/\//.test(c.sourceUrl) && (
                    <p>
                      <a href={c.sourceUrl} rel="noreferrer" target="_blank">
                        Artist page ↗
                      </a>
                    </p>
                  )}
                </details>
              </div>
            )
          })}
          {!count && <p>Try All local files or clear the category and search.</p>}
        </div>
      </dialog>
    </>
  )
}
