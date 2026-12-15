import type { Piece } from './terrain'
export function members(p: Piece, q: Piece) {
  return p.id === q.id || Boolean(p.group && p.group === q.group)
}
export function rigid(pieces: Piece[], p: Piece, next: Piece) {
  const angle = ((next.rotation - p.rotation) * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle)
  return pieces.map((q): Piece => {
    if (q.id === p.id) return next
    if (!members(p, q)) return q
    const x = q.position[0] - p.position[0],
      y = q.position[1] - p.position[1]
    return {
      ...q,
      rotation: q.rotation + next.rotation - p.rotation,
      position: [
        next.position[0] + x * c - y * s,
        next.position[1] + x * s + y * c,
        q.position[2] + (next.position[2] - p.position[2]),
      ],
    }
  })
}
export function duplicate(pieces: Piece[], p: Piece, id = () => String(crypto.randomUUID())) {
  const group = p.group ? id() : undefined
  return pieces
    .filter((q) => members(p, q))
    .map(
      (q): Piece => ({
        ...q,
        id: id(),
        group,
        position: [q.position[0] + 12, q.position[1] + 12, q.position[2]],
      }),
    )
}
