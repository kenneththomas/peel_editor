import { useEffect, useRef, useState } from 'react'

const PAGE_SIZE = 50

export default function GenerationHistory({ records, selectedId, onSelect, onRestore }) {
  const [requestedPage, setPage] = useState(0)
  const listRef = useRef(null)
  const pageCount = Math.max(1, Math.ceil(records.length / PAGE_SIZE))
  const page = Math.min(requestedPage, pageCount - 1)
  const start = page * PAGE_SIZE
  const visibleRecords = records.slice(start, start + PAGE_SIZE)

  useEffect(() => { setPage(current => Math.min(current, pageCount - 1)) }, [pageCount])
  useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0 }, [page])

  return <section className="history-panel" aria-labelledby="history-title">
    <div className="section-heading"><h2 id="history-title">Recent generations</h2><span>{records.length} runs</span></div>
    {!records.length ? <p className="muted">Your generations are saved here automatically, including their original inputs.</p> :
      <div className="history-list" ref={listRef}>{visibleRecords.map(record => <article key={record.id} className={`history-card ${selectedId === record.id ? 'selected' : ''}`}>
        <button className="history-preview" onClick={() => onSelect(record)} aria-label={`View generation: ${record.prompt}`}>
          {record.result ? <img loading="lazy" src={record.result.url} alt="" /> : <span>{record.status}</span>}
        </button>
        <div className="history-info"><p title={record.prompt}>{record.prompt}</p><small>{record.settings.model.split('/').pop()} · {new Date(record.timestamp).toLocaleString()}</small>
          {record.error && <small className="history-error">{record.error}</small>}
          <button onClick={() => onRestore(record)}>Restore inputs</button>
        </div>
      </article>)}</div>}
    {records.length > PAGE_SIZE && <nav className="history-pagination" aria-label="Generation history pages">
      <button onClick={() => setPage(page - 1)} disabled={page === 0}>Previous</button>
      <span aria-live="polite">Showing {start + 1}–{Math.min(start + PAGE_SIZE, records.length)} of {records.length}</span>
      <button onClick={() => setPage(page + 1)} disabled={page === pageCount - 1}>Next</button>
    </nav>}
  </section>
}
