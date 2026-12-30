import { useEffect, useRef, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import ImageUpload from './ImageUpload'
import SettingsPanel from './SettingsPanel'
import Dialog from './Dialog'
import { generateImage } from '../services/api'
import { parsePrompt } from '../services/generation'
import { imageFilename } from '../services/imageFilename'
import { blobToDataUrl, completeGeneration, getWorkflow, saveWorkflow, saveGeneration, saveImage, getPoseSets, savePoseSet } from '../services/gallery'
import { WORKFLOW_ID, newWorkflow, newPose, createWorkflowAttempts, retryWorkflowAttempt, createPoseSet, loadPoseSet, createUploadedOutfit, clearWorkflowResults } from '../services/workflow'
import './PoseWorkflow.css'

export default function PoseWorkflow({ active, incomingOutfit, onConsumeOutfit, apiKey, apiUrl, settings, onSettings, history, onRecord, onConnect, onLibraryChange }) {
  const [workflow, setWorkflow] = useState(newWorkflow)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState(null)
  const [poseSets, setPoseSets] = useState([])
  const [selectedSetId, setSelectedSetId] = useState('')
  const [setName, setSetName] = useState('')
  const [showSaveSet, setShowSaveSet] = useState(false)
  const [saveSetError, setSaveSetError] = useState('')
  const [savingSet, setSavingSet] = useState(false)
  const [setsReady, setSetsReady] = useState(false)
  const [previousPoses, setPreviousPoses] = useState(null)
  const [uploadingOutfit, setUploadingOutfit] = useState(false)
  const running = useRef(false)
  const controllers = useRef(new Map())
  const cancelled = useRef(false)
  const saveQueue = useRef(Promise.resolve())
  const clearedResultIds = new Set(workflow.clearedResultIds || [])
  const records = [...(workflow.importedOutfits || []), ...history.filter(record => record.workflowId === WORKFLOW_ID)].filter(record => !clearedResultIds.has(record.id))
  const chosen = records.find(record => record.id === workflow.selectedId && record.status === 'completed' && record.result)
  const outfitDropzone = useDropzone({
    accept: { 'image/*': [] }, multiple: false,
    disabled: !active || !ready || uploadingOutfit || busy,
    noClick: true, noKeyboard: true, noDragEventsBubbling: true,
    onDropAccepted: files => { void uploadOutfit(files[0]) },
    onDropRejected: () => setError('Drop one image at a time into the outfit box.'),
  })

  useEffect(() => {
    let mounted = true
    getWorkflow().then(saved => { if (mounted) { if (saved) setWorkflow(saved); setReady(true) } })
      .catch(err => { if (mounted) setError(`Workflow could not load: ${err.message}. Reload to try again.`) })
    getPoseSets().then(saved => { if (mounted) { setPoseSets(saved); setSetsReady(true) } })
      .catch(err => { if (mounted) setError(`Pose sets could not load: ${err.message}. Reload to try again.`) })
    return () => { mounted = false; cancelled.current = true; controllers.current.forEach(controller => controller.abort()) }
  }, [])
  useEffect(() => {
    if (!ready) return
    saveQueue.current = saveQueue.current.catch(() => {}).then(() => saveWorkflow(workflow))
    saveQueue.current.catch(err => setError(`Workflow could not be saved: ${err.message}`))
  }, [workflow, ready])

  async function storePoseSet(update = false) {
    if (savingSet) return
    const selected = poseSets.find(set => set.id === selectedSetId)
    try {
      if (update && !selected) return
      const record = createPoseSet(update ? selected.name : setName, workflow.poses, update ? selected.id : undefined)
      setSavingSet(true)
      await savePoseSet(record)
      setPoseSets(current => [record, ...current.filter(set => set.id !== record.id)])
      setSelectedSetId(record.id); setShowSaveSet(false); setSetName('')
      setNotice(`${update ? 'Updated' : 'Saved'} pose set “${record.name}”`)
    } catch (err) {
      const message = `Pose set could not be saved: ${err.message}`
      if (update) setError(message)
      else setSaveSetError(message)
    }
    finally { setSavingSet(false) }
  }
  function applyPoseSet() {
    const selected = poseSets.find(set => set.id === selectedSetId)
    if (!selected || busy) return
    setPreviousPoses(workflow.poses)
    setWorkflow(current => loadPoseSet(current, selected))
    setNotice(`Loaded pose set “${selected.name}”`)
  }

  function updateStep(id, changes) {
    setWorkflow(current => id === 'outfit' ? { ...current, outfit: { ...current.outfit, ...changes } }
      : { ...current, poses: current.poses.map(step => step.id === id ? { ...step, ...changes } : step) })
  }
  async function upload(file, index) {
    const id = crypto.randomUUID()
    setWorkflow(current => {
      const references = [...current.references]
      references[index ?? references.length] = { id, name: file.name, type: file.type, preview: null }
      return { ...current, references: references.slice(0, 2) }
    })
    try {
      const data = await blobToDataUrl(file)
      setWorkflow(current => ({ ...current, references: current.references.map(image => image.id === id ? { ...image, preview: data } : image) }))
    } catch (err) {
      setError(err.message)
      setWorkflow(current => ({ ...current, references: current.references.filter(image => image.id !== id) }))
    }
  }
  useEffect(() => {
    if (!ready || !incomingOutfit || busy || uploadingOutfit) return
    onConsumeOutfit()
    void uploadOutfit(incomingOutfit)
  }, [ready, incomingOutfit, busy, uploadingOutfit])

  async function uploadOutfit(file) {
    if (!file) return
    setUploadingOutfit(true); setError('')
    try {
      if (!file.type.startsWith('image/')) throw new Error('Choose an image file for your outfit.')
      const dataUrl = await blobToDataUrl(file)
      await new Promise((resolve, reject) => {
        const image = new Image()
        image.onload = resolve
        image.onerror = () => reject(new Error('This image could not be opened. Try another file.'))
        image.src = dataUrl
      })
      const record = createUploadedOutfit(file, dataUrl)
      setWorkflow(current => ({ ...current, importedOutfits: [record, ...(current.importedOutfits || [])], selectedId: record.id }))
      setNotice(`Uploaded “${file.name}” and selected it for poses`)
    } catch (err) { setError(`Outfit could not be uploaded: ${err.message}`) }
    finally { setUploadingOutfit(false) }
  }
  async function execute(record, connection) {
    const controller = new AbortController()
    controllers.current.set(record.id, controller)
    try {
      await saveGeneration(record)
      const files = await Promise.all(record.references.map(async image => {
        const response = await fetch(image.preview, { signal: controller.signal })
        if (!response.ok) throw new Error('Reference image could not be loaded')
        return new File([await response.blob()], image.name, { type: image.type })
      }))
      const result = await generateImage(connection.key, parsePrompt(record.prompt), files, record.settings, connection.url, controller.signal)
      let completed = { ...record, result, status: 'completed' }
      onRecord(completed)
      try { completed = await completeGeneration(record, result) }
      catch (err) {
        await saveGeneration(completed).catch(() => {})
        setError(`Image generated, but its local copy could not be saved: ${err.message}. Download it now.`)
      }
      onRecord(completed)
    } catch (err) {
      const failed = { ...record, status: err.name === 'AbortError' ? 'cancelled' : 'failed', error: err.name === 'AbortError' ? 'Request cancelled' : err.message }
      onRecord(failed)
      await saveGeneration(failed).catch(() => {})
    } finally { controllers.current.delete(record.id) }
  }
  async function run(build) {
    if (running.current || !ready) return
    if (!apiKey) { onConnect(); setError('Add an OpenRouter API key to run the workflow.'); return }
    let attempts
    try { attempts = build(); if (!attempts.length) throw new Error('Select at least one pose to run.') }
    catch (err) { setError(err.message); return }
    running.current = true; cancelled.current = false; setBusy(true); setError(''); setNotice('')
    const connection = { key: apiKey, url: apiUrl }
    attempts.forEach(onRecord)
    let next = 0, finished = 0
    setProgress(`0 / ${attempts.length} finished`)
    try {
      // Persist queued attempts too, so a reload reports them as interrupted.
      await Promise.all(attempts.map(saveGeneration))
      // Two workers bound provider traffic; each attempt owns a frozen set of inputs.
      await Promise.all(Array.from({ length: Math.min(2, attempts.length) }, async () => {
        while (next < attempts.length) {
          const record = attempts[next++]
          if (cancelled.current) {
            const skipped = { ...record, status: 'cancelled', error: 'Cancelled before starting' }
            onRecord(skipped); await saveGeneration(skipped).catch(() => {})
          } else await execute(record, connection)
          setProgress(`${++finished} / ${attempts.length} finished`)
        }
      }))
    } catch (err) {
      setError(`The run could not be saved: ${err.message}`)
      for (const record of attempts) {
        const failed = { ...record, status: 'failed', error: 'Run could not be saved. No generation was started.' }
        onRecord(failed)
        await saveGeneration(failed).catch(() => {})
      }
    } finally { running.current = false; setBusy(false) }
  }
  function buildStep(step) {
    if (step.id === 'outfit') return createWorkflowAttempts(step, settings, workflow.references)
    if (!chosen) throw new Error('Choose an outfit result before running poses.')
    return createWorkflowAttempts(step, settings, [{ name: chosen.filename || `outfit-${chosen.id}.png`, type: chosen.blob?.type || chosen.imageType || 'image/png', preview: chosen.result.url }], chosen.id)
  }
  async function save(record) {
    try {
      await saveImage(record.result, { generationId: record.id, prompt: record.prompt, settings: record.settings, references: record.references, title: record.stepName, timestamp: record.timestamp })
      onLibraryChange(); setNotice('Saved to your library')
    } catch (err) { setError(`Unable to save image: ${err.message}`) }
  }
  function clearResults(results) {
    if (busy) return
    const cleared = results.filter(record => record.status !== 'pending')
    if (!cleared.length) return
    setWorkflow(current => clearWorkflowResults(current, cleared))
    setPreview(current => cleared.some(record => record.id === current?.id) ? null : current)
    setNotice(`Cleared ${cleared.length === 1 ? '1 result' : `${cleared.length} results`} from the workflow`)
  }
  function renderStep(step, outfit = false) {
    const attempts = records.filter(record => record.stepId === step.id)
    const failed = attempts.filter(record => ['failed', 'cancelled', 'interrupted'].includes(record.status) && !attempts.some(attempt => attempt.retryOf === record.id))
    return <section className="workflow-card" key={step.id} aria-label={step.name}>
      <div className="workflow-step-heading">
        {outfit ? <h2>1. Choose or create an outfit</h2> : <><label className="workflow-check"><input type="checkbox" checked={step.enabled} onChange={e => updateStep(step.id, { enabled: e.target.checked })} />Include</label><input aria-label="Pose name" value={step.name} onChange={e => updateStep(step.id, { name: e.target.value })} /></>}
        <label className="workflow-count">Images<select aria-label={`${step.name} generation count`} value={step.count} onChange={e => updateStep(step.id, { count: Number(e.target.value) })}>{[1, 2, 3, 4].map(n => <option key={n}>{n}</option>)}</select></label>
      </div>
      {outfit && <div {...outfitDropzone.getRootProps()} className={`workflow-outfit-upload ${outfitDropzone.isDragAccept ? 'drag-accept' : ''} ${outfitDropzone.isDragReject ? 'drag-reject' : ''}`}><button disabled={uploadingOutfit || busy} onClick={outfitDropzone.open}>{uploadingOutfit ? 'Uploading outfit…' : 'Upload outfit image'}</button><input {...outfitDropzone.getInputProps({ 'aria-label': 'Upload outfit image' })} /><p className="muted" role="status">{outfitDropzone.isDragReject ? 'Drop one image at a time.' : outfitDropzone.isDragAccept ? 'Drop to use this outfit for poses.' : 'Drag an outfit image here or upload one to use it for poses. Clipboard paste goes to Input Images.'}</p></div>}
      <p className="muted">{outfit ? 'Or generate an outfit using your original references, then choose a result below.' : chosen ? 'Uses the chosen outfit image. Earlier results keep their original reference.' : 'Waiting for you to choose an outfit result.'}</p>
      <label className="workflow-prompt">{outfit ? 'Outfit prompt' : 'Pose prompt'}<textarea aria-label={outfit ? 'Outfit prompt' : `${step.name} pose prompt`} rows={4} value={step.prompt} placeholder={outfit ? 'Dress this person in… Preserve their identity.' : 'Describe the pose…'} onChange={e => updateStep(step.id, { prompt: e.target.value })} /></label>
      <div className="workflow-actions">
        <button disabled={busy || !step.prompt.trim() || (!outfit && !chosen)} onClick={() => run(() => buildStep(step))}>Run {outfit ? 'outfit' : 'pose'} · {step.count} {step.count === 1 ? 'image' : 'images'}</button>
        {failed.length > 0 && <button disabled={busy} onClick={() => run(() => failed.map(retryWorkflowAttempt))}>Retry unsuccessful · {failed.length}</button>}
        {!outfit && <button disabled={busy} onClick={() => setWorkflow(current => ({ ...current, poses: current.poses.filter(pose => pose.id !== step.id) }))}>Remove pose</button>}
      </div>
      {failed.length > 0 && <p className="muted">Retries reuse each attempt’s original prompt and reference.</p>}
      {attempts.length > 0 && <div className="workflow-results">{attempts.map(record => <article className={`workflow-result ${workflow.selectedId === record.id ? 'chosen' : ''}`} key={record.id}>
        {record.result ? <button className="workflow-image" aria-label={`Preview ${record.stepName} result`} onClick={() => setPreview(record)}><img src={record.result.url} alt={`${record.stepName} result`} /></button> : <div className="workflow-placeholder" role="status">{record.status === 'pending' ? 'Queued / generating…' : record.status}</div>}
        <div className="workflow-result-info"><small>{new Date(record.timestamp).toLocaleString()}</small>
          {record.source === 'upload' && <p className="workflow-badge">Uploaded outfit · {record.filename}</p>}
          {record.error && <p className="workflow-error">{record.error}</p>}
          {!outfit && record.parentId !== workflow.selectedId && <p className="workflow-badge">Reference changed</p>}
          {record.source !== 'upload' && record.prompt !== step.prompt && <p className="workflow-badge">Earlier prompt version</p>}
          {record.result && <>
            {outfit && <button aria-pressed={workflow.selectedId === record.id} onClick={() => setWorkflow(current => ({ ...current, selectedId: record.id }))}>{workflow.selectedId === record.id ? '✓ Chosen outfit' : 'Use for poses'}</button>}
            {record.source !== 'upload' && <button disabled={busy} onClick={() => run(() => [retryWorkflowAttempt(record)])}>Generate another</button>}
            <button onClick={() => save(record)}>Save to library</button>
          </>}
          <button disabled={busy || record.status === 'pending'} aria-label={`Clear ${record.stepName} result from workflow`} onClick={() => clearResults([record])}>Clear image</button>
        </div>
      </article>)}</div>}
    </section>
  }
  if (!ready) return <div className="workflow-page"><p role="status">Loading workflow…</p>{error && <p role="alert">{error}</p>}</div>
  const selectedPoses = workflow.poses.filter(pose => pose.enabled)
  const total = selectedPoses.reduce((sum, pose) => sum + pose.count, 0)
  return <main className="workflow-page">
    <div className="workspace-heading"><span className="eyebrow">REFERENCE → OUTFIT → POSES</span><h2>One look. Every pose.</h2><p>Upload an outfit or create one, then branch into poses.</p></div>
    <div className="workflow-actions workflow-clear"><button disabled={busy || !records.some(record => record.status !== 'pending')} onClick={() => clearResults(records)}>Clear all workflow images</button><span className="muted">Clears results from this panel. Create history and saved library images are kept.</span></div>
    {error && <div className="error-message" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss workflow error">×</button></div>}
    {notice && <p role="status" className="workflow-badge">{notice}</p>}
    <div className="workflow-layout"><aside className="workflow-sidebar">
      {active && <><ImageUpload uploadedImages={workflow.references} onImageUpload={upload} onClear={index => setWorkflow(current => ({ ...current, references: current.references.filter((_, i) => i !== index) }))} /><SettingsPanel apiKey={apiKey} settings={settings} onChange={onSettings} /></>}
      <div className="workflow-card"><h2>Your chain</h2><ol className="workflow-chain"><li>Original person references</li><li>Create and choose an outfit</li><li>Run your selected poses</li></ol><p className="muted">Prompts, references, selections, and results save in this browser automatically.</p></div>
      {busy && <div className="workflow-card" role="status"><p>{progress}</p><button onClick={() => { cancelled.current = true; controllers.current.forEach(controller => controller.abort()) }}>Cancel remaining</button></div>}
    </aside><div className="workflow-steps">
      {renderStep(workflow.outfit, true)}
      <div className="workflow-bridge">↓ {chosen ? <><img src={chosen.result.url} alt="Chosen outfit reference" /><span>Chosen outfit → shared by every pose</span></> : <span>Choose an outfit result above to continue</span>}</div>
      <div className="workflow-pose-heading"><div><span className="eyebrow">BRANCH FROM YOUR OUTFIT</span><h2>2. Explore poses</h2></div><div className="workflow-actions"><button onClick={() => setWorkflow(current => ({ ...current, poses: [...current.poses, newPose()] }))}>+ Add pose</button><button className="save-button" disabled={busy || !chosen || !total} onClick={() => run(() => selectedPoses.flatMap(buildStep))}>Run selected poses · {total} images</button></div></div>
      <section className="workflow-card workflow-pose-sets" aria-label="Saved pose sets">
        <div className="workflow-step-heading"><h2>Pose sets</h2><button disabled={!setsReady || savingSet || !workflow.poses.length} onClick={() => { setSetName(''); setSaveSetError(''); setShowSaveSet(true) }}>Save pose set…</button></div>
        <p className="muted">Save pose names, prompts, image counts, and checked poses for another outfit.</p>
        <div className="workflow-actions"><label className="workflow-set-picker">Saved set<select aria-label="Saved pose set" value={selectedSetId} disabled={!setsReady || !poseSets.length} onChange={e => setSelectedSetId(e.target.value)}><option value="">{setsReady ? poseSets.length ? 'Choose a pose set' : 'No saved sets yet' : 'Loading pose sets…'}</option>{poseSets.map(set => <option key={set.id} value={set.id}>{set.name} ({set.poses.length} poses)</option>)}</select></label>
          <button disabled={busy || !selectedSetId} onClick={applyPoseSet}>Load poses</button>
          <button disabled={!selectedSetId || savingSet || !workflow.poses.length} onClick={() => storePoseSet(true)}>Update saved set</button>
        </div>
        <p className="muted">Loading replaces the pose list and keeps your references and chosen outfit. Earlier images remain in Create history.</p>
        {previousPoses && <div className="undo-notice" role="status">Pose list replaced.<button disabled={busy} onClick={() => { setWorkflow(current => ({ ...current, poses: previousPoses })); setPreviousPoses(null); setNotice('Previous pose list restored') }}>Undo load</button></div>}
      </section>
      {workflow.poses.map(step => renderStep(step))}
      {!workflow.poses.length && <p className="muted">Add a pose to start branching from your outfit.</p>}
    </div></div>
    {showSaveSet && <Dialog title="Save pose set" onClose={() => { if (!savingSet) setShowSaveSet(false) }}><form onSubmit={event => { event.preventDefault(); void storePoseSet() }}><label className="field-label" htmlFor="pose-set-name">Set name</label><input id="pose-set-name" value={setName} onChange={event => setSetName(event.target.value)} placeholder="e.g. Fashion lookbook" maxLength={120} autoFocus required /><p className="muted">Save all {workflow.poses.length} poses with their prompts, image counts, and checked state. Images and outfit references stay in your workflow.</p>{saveSetError && <p className="workflow-error" role="alert">{saveSetError}</p>}<button className="save-button" type="submit" disabled={savingSet || !setName.trim()}>{savingSet ? 'Saving…' : 'Save set'}</button></form></Dialog>}
    {preview && <Dialog title={preview.stepName} onClose={() => setPreview(null)}><img className="workflow-preview" src={preview.result.url} alt={preview.stepName} /><p className="saved-prompt">{preview.prompt}</p><p className="muted">{preview.settings.model}</p><div className="workflow-actions"><a className="download-button" href={preview.result.url} download={imageFilename(preview)} target="_blank" rel="noreferrer">Download image</a><button onClick={() => save(preview)}>Save to library</button></div></Dialog>}
  </main>
}
