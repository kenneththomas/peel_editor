import { useEffect, useState } from 'react'
import { favoriteIds } from '../services/gallery'
import { imageFilename } from '../services/imageFilename'
import Dialog from './Dialog'

function RunState({ record }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (record.status !== 'pending') return
    setNow(Date.now())
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [record.status])
  const elapsed = Math.max(0, Math.floor((now - Date.parse(record.startedAt || record.timestamp)) / 1000))
  return <span className="run-state">{record.status === 'pending' ? 'Running · ' + elapsed + 's' : record.status}</span>
}

export default function GenerationHistory({ records, selectedId, onSelect, onRestore, onImport, onRetry, onCancel, collapsed, onToggle, libraryVersion }) {
  const [filter, setFilter] = useState('all')
  const [favorites, setFavorites] = useState(new Set())
  const [limit, setLimit] = useState(50)
  const [menu, setMenu] = useState(null)
  useEffect(() => {
    if (filter !== 'favorites') return
    let current = true
    favoriteIds().then(ids => { if (current) setFavorites(ids) }).catch(() => setFilter('all'))
    return () => { current = false }
  }, [libraryVersion, filter])

  const groups = new Map()
  for (const record of records) {
    if (filter === 'favorites' && !favorites.has(record.id)) continue
    if (filter === 'completed' && !record.result) continue
    const active = ['pending', 'queued'].includes(record.status)
    if (filter === 'failed' && (record.result || active)) continue
    if (filter === 'active' && !active) continue
    const id = record.groupId || record.id
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(record)
  }

  return <aside className="filmstrip" aria-label="Generation history">
    <button className="rail-toggle" onClick={onToggle} aria-expanded={!collapsed} title="Toggle history">{collapsed ? '↶' : 'History  ›'}</button>
    {!collapsed && <>
      <select aria-label="Filter history" value={filter} onChange={e => { setFilter(e.target.value); setLimit(50) }}>
        <option value="all">All runs</option><option value="active">In progress</option><option value="favorites">Favorites</option>
        <option value="completed">Success</option><option value="failed">Unsuccessful</option>
      </select>
      <div className="film-list">
        {!groups.size && <p className="muted">{records.length ? 'No matches' : 'Runs appear here'}</p>}
        {[...groups].slice(0, limit).map(([id, group]) => <div className="film-group" key={id}>
          {group.sort((a,b) => a.groupIndex - b.groupIndex).map(record =>
            <div key={record.id} className="film-item">
              <button className="history-preview" aria-pressed={selectedId === record.id}
                title={record.prompt + '\n' + record.settings.model + '\n' + new Date(record.timestamp).toLocaleString()}
                onClick={() => onSelect(record)} onContextMenu={e => { e.preventDefault(); setMenu(record) }}>
                {record.result ? <img loading="lazy" src={record.result.url} alt={record.prompt}/> : <>
                  <span className="run-prompt">{record.prompt}</span>
                  <RunState record={record} />
                </>}
              </button>
              {record.result ? <button className="film-more" aria-label="Generation actions" onClick={() => setMenu(record)}>•••</button>
                : ['pending', 'queued'].includes(record.status)
                  ? !record.workflowId && <button aria-label={'Cancel ' + record.prompt} onClick={() => onCancel(record.id)}>Cancel</button>
                  : <button onClick={() => onRetry(record)}>Retry</button>}
            </div>)}
        </div>)}
        {groups.size > limit && <button onClick={() => setLimit(limit + 50)}>More</button>}
      </div>
    </>}
    {menu && <Dialog title="Generation actions" onClose={() => setMenu(null)}>
      <p className="muted">{menu.prompt}</p>
      <div className="image-actions">
        <button onClick={() => { onRestore(menu); setMenu(null) }}>Restore inputs</button>
        {menu.result && <>
          <button onClick={() => { onImport(menu); setMenu(null) }}>Use as reference</button>
          <a className="download-button" href={menu.result.url} download={imageFilename(menu)}>Download</a>
        </>}
      </div>
    </Dialog>}
  </aside>
}
