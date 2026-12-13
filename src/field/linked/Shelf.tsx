import { useEffect, useState } from 'react'
import type { Card } from '../model'
import { DENSE_BYTES } from '../../foundry/dense'

export function Shelf({ place }: { place: (card: Card) => void }) {
  const [rows, show] = useState<Card[]>([])
  const [query, search] = useState('')
  useEffect(() => {
    fetch('/field-shelf.json')
      .then(async (response) => {
        if (!response.ok) return
        const data: Card[] = await response.json()
        show(data.filter((c) => /^[a-f0-9]{64}$/.test(c.hash) && c.size <= DENSE_BYTES))
      })
      .catch(() => show([]))
  }, [])
  if (!rows.length) return null
  const matches = rows.filter((c) =>
    [c.title, c.file, c.creator, c.hash, ...(c.tags ?? [])]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  )
  return (
    <details>
      <summary>Local shelf · {rows.length.toLocaleString()} originals</summary>
      <input
        type="search"
        placeholder="Search files, creators or SHA-256"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <small>{matches.length} matches · first 40 shown</small>
      <div className="shelf-results">
        {matches.slice(0, 40).map((c) => (
          <button key={c.hash} onClick={() => place(c)}>
            {c.file}
            <br />
            <small>
              {c.creator} · {(c.size / 1048576).toFixed(1)} MiB
            </small>
          </button>
        ))}
      </div>
    </details>
  )
}
