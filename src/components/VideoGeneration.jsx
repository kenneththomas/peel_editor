import { useEffect, useRef, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { listFrameVideoModels, submitVideo, waitForVideo } from '../services/openRouterVideo'
import './VideoGeneration.css'

const videoOptions = [
  ['duration', 'Duration', 'supported_durations', [10, 5]],
  ['resolution', 'Resolution', 'supported_resolutions', ['480p']],
  ['aspect_ratio', 'Aspect ratio', 'supported_aspect_ratios'],
]
const jobMessages = {
  pending: 'Queued on OpenRouter…',
  in_progress: 'Generating video…',
  completed: 'Downloading video…',
}

function useObjectUrl(blob) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) { setUrl(''); return }
    const nextUrl = URL.createObjectURL(blob)
    setUrl(nextUrl)
    return () => URL.revokeObjectURL(nextUrl)
  }, [blob])
  return url
}

export default function VideoGeneration({ apiKey, source, onSource, onConnect }) {
  const [prompt, setPrompt] = useState('')
  const [models, setModels] = useState([])
  const [modelId, setModelId] = useState('')
  const [overrides, setOverrides] = useState({})
  const [catalogStatus, setCatalogStatus] = useState('')
  const [catalogError, setCatalogError] = useState('')
  const [catalogAttempt, setCatalogAttempt] = useState(0)
  const [jobId, setJobId] = useState(null)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [result, setResult] = useState(null)
  const request = useRef(null)
  const model = models.find(item => item.id === modelId) || models[0]
  const options = Object.fromEntries(videoOptions.map(([key, , capability, preferred = []]) => {
    const supported = model?.[capability] || []
    const override = overrides[key]
    const value = override === '' || supported.includes(override) ? override : preferred.find(item => supported.includes(item))
    return [key, value ?? '']
  }))
  const frameUrl = useObjectUrl(source?.file)
  const previewUrl = useObjectUrl(result?.blob)
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'] },
    multiple: false,
    disabled: Boolean(progress),
    onDropAccepted: ([file]) => { onSource({ file, name: file.name }); setUploadError('') },
    onDropRejected: () => setUploadError('Choose one JPG, PNG, or WebP image.'),
  })

  useEffect(() => {
    setCatalogError('')
    if (!apiKey) {
      setModels([])
      setCatalogStatus('')
      return
    }
    const controller = new AbortController()
    setCatalogStatus('Loading video models…')
    listFrameVideoModels(apiKey, controller.signal).then(items => {
      if (controller.signal.aborted) return
      setModels(items)
      setCatalogStatus(items.length ? '' : 'No first-frame models are available.')
    }).catch(err => {
      if (controller.signal.aborted) return
      setModels([])
      setCatalogStatus('')
      setCatalogError(err.message)
    })
    return () => controller.abort()
  }, [apiKey, catalogAttempt])

  useEffect(() => () => request.current?.abort(), [])

  async function generate(event) {
    event.preventDefault()
    if (request.current) return
    if (!apiKey) { onConnect(); return }
    if (!jobId && (!source || !prompt.trim() || !model || catalogStatus || catalogError)) return

    const controller = new AbortController()
    request.current = controller
    setError('')
    setProgress(jobId ? 'Checking video job…' : 'Submitting first frame…')
    try {
      const settings = { model: model?.id, prompt: prompt.trim() }
      for (const [key, value] of Object.entries(options)) {
        if (value !== '') settings[key] = value
      }
      const id = jobId || await submitVideo(apiKey, source, settings, controller.signal)
      setJobId(id)
      const blob = await waitForVideo(apiKey, id, status => {
        setProgress(jobMessages[status] || 'Checking video job…')
        if (['failed', 'cancelled', 'expired'].includes(status)) setJobId(null)
      }, controller.signal)
      setResult({ id, blob })
      setJobId(null)
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message || 'Unable to generate video')
    } finally {
      request.current = null
      if (!controller.signal.aborted) setProgress('')
    }
  }

  return <main className="main-content" aria-label="Image to video workspace">
    <form className="left-panel video-generation-form" onSubmit={generate}>
      <div className="workspace-heading">
        <h2>Image to video</h2>
        <p>Set the first frame and describe how it should move.</p>
      </div>
      <fieldset disabled={Boolean(progress)}>
        <legend>First frame</legend>
        <div {...getRootProps({ className: `dropzone${isDragActive ? ' active' : ''}`, role: 'button', 'aria-label': 'Choose first frame' })}>
          <input {...getInputProps({ 'aria-label': 'First frame image file' })} />
          {source && <img className="video-first-frame" src={source.url || frameUrl || undefined} alt="First frame preview" />}
          <p className="dropzone-text">{source ? 'Drop or choose a replacement' : 'Drop or choose a JPG, PNG, or WebP'}</p>
        </div>
        {source && <div className="video-frame-file"><span>{source.name}</span><button type="button" onClick={() => { onSource(null); setUploadError('') }}>Remove</button></div>}
        {uploadError && <p role="alert" className="video-upload-error">{uploadError}</p>}
      </fieldset>
      <fieldset disabled={Boolean(progress)}>
        <legend>Generation settings</legend>
        <label className="video-generation-field">Motion prompt
          <textarea rows={4} value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="The camera slowly pushes in as the leaves sway." />
        </label>
        <label className="video-generation-field">OpenRouter model
          <select value={model?.id || ''} disabled={!models.length || Boolean(catalogStatus)} onChange={event => { setModelId(event.target.value); setOverrides({}) }}>
            {!models.length && <option value="">No model selected</option>}
            {models.map(item => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}
          </select>
        </label>
        {catalogStatus && <p role="status" className="muted">{catalogStatus}</p>}
        {catalogError && <div className="video-catalog-error">
          <p role="alert" className="muted">Could not load models. {catalogError}</p>
          <button type="button" onClick={() => setCatalogAttempt(attempt => attempt + 1)}>Retry models</button>
        </div>}
        <div className="video-generation-options">
          {videoOptions.map(([key, label, capability]) => Boolean(model?.[capability]?.length) &&
            <label key={key} className="video-generation-field">{label}
              <select value={options[key]} onChange={event => {
                const value = event.target.value
                setOverrides(previous => ({ ...previous, [key]: key === 'duration' && value ? Number(value) : value }))
              }}>
                <option value="">Model default</option>
                {model[capability].map(value => <option key={value} value={value}>{key === 'duration' ? `${value} s` : value}</option>)}
              </select>
            </label>)}
        </div>
      </fieldset>
      <div className="generate-section">
        {apiKey ? <button type="submit" className="generate-button" disabled={Boolean(progress) || (!jobId && (!model || !source || !prompt.trim() || Boolean(catalogStatus || catalogError)))}>
          {progress ? 'Working…' : jobId ? 'Check existing job' : 'Generate video'}
        </button> : <button type="button" className="generate-button" onClick={onConnect}>Connect OpenRouter</button>}
        {jobId && !progress && <button type="button" onClick={() => { setJobId(null); setError('') }}>Dismiss job</button>}
      </div>
    </form>
    <section className="image-display-container video-generation-output" aria-label="Video result">
      <div className="canvas-heading"><h2>{result ? 'Last generated video' : 'Video preview'}</h2></div>
      <div className="video-generation-player">
        {previewUrl ? <video src={previewUrl} controls playsInline aria-label="Generated video" /> :
          <p className="muted" role="status">{progress || 'Your video will appear here.'}</p>}
      </div>
      {previewUrl && <p className="muted" role="status">{progress || 'Video ready'}</p>}
      {error && <div className="error-message" role="alert">{error}</div>}
      {previewUrl && <div className="image-actions"><a href={previewUrl} download={`peel-${result.id}.${result.blob.type === 'video/webm' ? 'webm' : 'mp4'}`} className="download-button">Download video</a></div>}
    </section>
  </main>
}
