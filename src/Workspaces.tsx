import './workspaces.css'

const spaces = {
  studio: [
    'Scenic Studio',
    'Browse original STLs, compose and prepare plates',
    'src/field/linked/index.html',
  ],
  editor: ['Tile editor', 'Design and export a modular tile', 'index.html'],
  battlefield: [
    'Battlefield Designer',
    'Arrange tiles on an 8 × 8 board',
    'src/battlefield/index.html',
  ],
  foundry: ['Iron Foundry', 'Inspect meshes, edit parts and export', 'src/foundry/index.html'],
  field: ['Field Studio', 'Compose terrain from your library', 'src/field/index.html'],
}

export function Workspaces({ active }: { active: keyof typeof spaces }) {
  // Keep unsaved editor and board sessions open. The two mesh tools share
  // IndexedDB and reload in place so returning picks up newly saved parts.
  const base = active === 'editor' ? './' : active === 'studio' ? '../../../' : '../../'
  const separate = active === 'editor' || active === 'battlefield' || active === 'studio'
  return (
    <>
      <button type="button" className="workspace-trigger" popoverTarget="workspace-list">
        Workspaces <span aria-hidden="true">▾</span>
      </button>
      <div id="workspace-list" popover="auto" role="navigation" aria-label="Trenchworks workspaces">
        <b>Trenchworks</b>
        {Object.entries(spaces).map(([id, [title, detail, path]]) => {
          const external = separate || id === 'editor' || id === 'battlefield' || id === 'studio'
          return id === active ? (
            <div key={id} aria-current="page">
              {title}
              <small>Current workspace</small>
            </div>
          ) : (
            <a
              key={id}
              href={base + path + (active === 'foundry' && id === 'field' ? '#parts' : '')}
              target={external ? '_blank' : undefined}
              rel="noopener"
              onClick={(e) => e.currentTarget.parentElement?.hidePopover()}
            >
              {title}
              {external && ' ↗'}
              <small>{detail}</small>
            </a>
          )
        })}
        <small>Save before switching. ↗ opens a new tab.</small>
      </div>
    </>
  )
}
