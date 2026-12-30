import { useState, useEffect, useRef } from 'react'
import { imageFilename } from '../services/imageFilename'
import './ImageDisplay.css'

const fit = { scale: 1, x: 0, y: 0 }

function Photo({ generation, url, comparing }) {
  const stage = useRef(null)
  const image = useRef(null)
  const drag = useRef(null)
  const [view, setView] = useState(fit)
  const [size, setSize] = useState('')
  const [split, setSplit] = useState(50)
  const [reference, setReference] = useState(0)
  const zoom = (factor) => setView(prev => {
    const scale = Math.min(10, prev.scale * factor)
    if (scale <= 1) return fit
    return { scale, x: prev.x * scale / prev.scale, y: prev.y * scale / prev.scale }
  })
  useEffect(() => {
    const node = stage.current
    function wheel(e) {
      if (e.ctrlKey || comparing) return
      e.preventDefault()
      zoom(Math.exp(-e.deltaY * 0.0015))
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [comparing])
  return <>
    <div className="photo-stage" ref={stage} style={{ touchAction: view.scale > 1 ? 'none' : 'auto', cursor: view.scale > 1 ? 'grab' : 'auto' }}
      onPointerDown={e => {
        if (view.scale === 1) return
        stage.current.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX - view.x, y: e.clientY - view.y }
      }}
      onLostPointerCapture={() => { drag.current = null }}
      onPointerMove={e => {
        if (drag.current) setView({ ...view, x: e.clientX - drag.current.x, y: e.clientY - drag.current.y })
      }}>
      <img ref={image} src={url} draggable={false} alt={generation.prompt}
        style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' }}
        onLoad={e => setSize(e.target.naturalWidth + ' × ' + e.target.naturalHeight)} />
      {comparing && <>
        <img src={generation.references[reference].preview} alt="Original reference" style={{ clipPath: 'inset(0 ' + (100-split) + '% 0 0)' }} />
        <i style={{ left: split + '%' }} />
      </>}
    </div>
    <div className="photo-info">{generation.settings.model.split('/').pop()} · {size} · Seed {generation.settings.seed ?? 'random'}</div>
    <div className="zoom-tools">
      {comparing ? <>
        <select aria-label="Compare reference" value={reference} onChange={e => setReference(Number(e.target.value))}>
          {generation.references.map((ref,i) => <option key={i} value={i}>{ref.label || 'Ref ' + (i+1)}</option>)}
        </select>
        <input type="range" aria-label="Reveal reference" value={split} onChange={e => setSplit(Number(e.target.value))} />
      </> : <>
        <button aria-label="Zoom out" onClick={() => zoom(0.8)}>−</button>
        <button title="Fit image" onClick={() => setView(fit)}>{Math.round(view.scale * 100)}%</button>
        <button title="Actual size" onClick={() => {
          const img = image.current
          setView({ ...fit, scale: Math.max(img.naturalWidth / img.clientWidth, img.naturalHeight / img.clientHeight) || 1 })
        }}>1:1</button>
        <button aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button>
      </>}
    </div>
  </>
}

export default function ImageDisplay({ generatedImage, loading, generation, onSave, onImport, onAnimate, onRestore, generations, onSelect, onGenerateAdditional, canGenerateAdditional, onWorkflow, onRetry, onCancel }) {
  const [mode, setMode] = useState('single')
  const [full, setFull] = useState(false)
  const queued = generation?.status === 'queued'
  const [elapsed, setElapsed] = useState(0)
  const [saving, setSaving] = useState(false)
  const index = generations.findIndex(record => record.id === generation?.id)
  const move = step => onSelect(generations[(index + step + generations.length) % generations.length])
  const url = generatedImage?.url
  const multiple = generations.length > 1
  const grid = multiple && mode === 'grid'
  const comparable = url && generation.references?.length > 0
  const comparing = !!comparable && mode === 'compare'
  useEffect(() => {
    if (!loading) return
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - Date.parse(generation.startedAt || generation.timestamp)) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [loading, generation?.id])
  useEffect(() => { setMode('single') }, [generation?.groupId || generation?.id])
  useEffect(() => {
    const key = e => {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') setFull(false)
      if (!multiple || e.target.closest('input,textarea,select,[contenteditable=true]') || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === 'ArrowLeft') move(-1)
      if (e.key === 'ArrowRight') move(1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const thumbnail = (item,i) => <button key={item.id} aria-pressed={item.id === generation.id}
    aria-label={'View image ' + (i+1) + ' · ' + item.status} onClick={() => { onSelect(item); setMode('single') }}>
    {item.result ? <img src={item.result.url} alt="" /> : item.status}
  </button>
  return <div className={'viewer' + (full ? ' enlarged' : '')}>
    <div className="viewer-head"><h2>Preview</h2>
      {multiple && <button aria-pressed={grid} onClick={() => setMode(grid ? 'single' : 'grid')}>Grid</button>}
      {comparable && <button aria-pressed={comparing} onClick={() => setMode(comparing ? 'single' : 'compare')}>Compare</button>}
      {generation && <button onClick={() => setFull(!full)}>{full ? 'Exit fullscreen' : 'Fullscreen'}</button>}
    </div>
    <div className="preview-area" aria-busy={loading || queued}>
      {grid ? <div className="preview-grid">{generations.map(thumbnail)}</div>
        : url ? <Photo key={generation.id + comparing} generation={generation} url={url} comparing={comparing}/>
        : <div className="canvas-empty">
          <span aria-hidden="true">{loading ? <div className="spinner" /> : '◒'}</span>
          <h3>{queued ? 'Queued' : loading ? 'Generating · ' + elapsed + 's' : generation ? 'Generation ' + generation.status : 'Start with a prompt'}</h3>
          <p className="run-description">{generation?.error || generation?.prompt || (!generation && 'Describe an image or add a reference to get started.')}</p>
        </div>}
    </div>
    {multiple && !grid && <nav className="result-strip" aria-label="Batch results">
      <button aria-label="Previous image" onClick={() => move(-1)}>←</button>
      {generations.map(thumbnail)}
      <button aria-label="Next image" onClick={() => move(1)}>→</button>
    </nav>}
    {generation && !grid && <div className="viewer-actions">
      {url && <>
        <button disabled={saving} onClick={async () => { setSaving(true); try { await onSave() } finally { setSaving(false) } }} className="save-button">{saving ? 'Saving…' : 'Save to library'}</button>
        <a href={url} download={imageFilename(generation)} className="download-button">Download</a>
        <button onClick={() => { setFull(false); onImport() }}>Use as reference</button>
        <button onClick={() => { setFull(false); onWorkflow() }}>Send to Workflow</button>
        <button onClick={onAnimate}>Animate</button>
      </>}
      {(queued || loading) && !generation.workflowId && <button onClick={() => onCancel(generation.id)}>Cancel image</button>}
      {!url && !loading && !queued ? <button onClick={onRetry}>Retry</button> :
        generations.length < 4 && <button onClick={onGenerateAdditional} disabled={!canGenerateAdditional} title="Use original inputs">Generate another</button>}
      <button onClick={() => { setFull(false); onRestore() }}>Restore inputs</button>
    </div>}
  </div>
}
