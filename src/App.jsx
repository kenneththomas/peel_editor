import { useState, useEffect, useRef } from 'react'
import ImageUpload from './components/ImageUpload'
import JSONEditor from './components/JSONEditor'
import ImageDisplay from './components/ImageDisplay'
import SettingsPanel from './components/SettingsPanel'
import Gallery from './components/Gallery'
import Feed from './components/Feed'
import Profile from './components/Profile'
import PostModal from './components/PostModal'
import VideoEditor from './components/VideoEditor'
import VideoGeneration from './components/VideoGeneration'
import Dialog from './components/Dialog'
import GenerationHistory from './components/GenerationHistory'
import PoseWorkflow from './components/PoseWorkflow'
import { createGenerationQueue, concurrencyLimit, MAX_CONCURRENCY } from './services/generationQueue'
import { generateImage } from './services/api'
import { saveImage, getImageCount, getGenerations, saveGeneration, completeGeneration } from './services/gallery'
import { createGeneration, parsePrompt, createGenerationBatch, generationGroup, MAX_GENERATIONS } from './services/generation'
import { createPost, getPostCount } from './services/feed'
import './App.css'
import './studio.css'
import './create.css'

const DEFAULT_SETTINGS = { seed: null, model: import.meta.env.VITE_OPENROUTER_MODEL || 'bytedance-seed/seedream-5-0-flash' }
const MAX_REFERENCE_IMAGES = 4
const views = ['generator', 'workflow', 'gallery', 'feed', 'video-editor', 'video-generation']
const readView = () => views.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'generator'
function storedSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('settings') || '{}')
    return { ...DEFAULT_SETTINGS, ...saved, model: saved.model || (saved.useLiteModel ? 'google/gemini-3.1-flash-lite-image' : DEFAULT_SETTINGS.model) }
  } catch { return DEFAULT_SETTINGS }
}

function App() {
  const [currentView, setCurrentView] = useState(readView)
  const [videoVisited, setVideoVisited] = useState(readView() === 'video-editor')
  const [videoGenerationVisited, setVideoGenerationVisited] = useState(readView() === 'video-generation')
  const [videoSource, setVideoSource] = useState(null)
  const [workflowVisited, setWorkflowVisited] = useState(readView() === 'workflow')
  const [profileUsername, setProfileUsername] = useState(null)
  const [uploadedImages, setUploadedImages] = useState([])
  const [edits, setEdits] = useState({ values: [''], index: 0 })
  const prompt = edits.values[edits.index]
  function setPrompt(value) {
    setEdits(({ values, index }) => {
      if (values[index] === value) return { values, index }
      const next = [...values.slice(0, index + 1).slice(-99), value]
      return { values: next, index: next.length - 1 }
    })
  }
  const [incomingOutfit, setIncomingOutfit] = useState(null)
  const [historyCollapsed, setHistoryCollapsed] = useState(false)
  const [activeGeneration, setActiveGeneration] = useState(null)
  const [history, setHistory] = useState([])
  const [concurrency, setConcurrency] = useState(() => concurrencyLimit(localStorage.getItem('createConcurrency')))
  const runningCount = history.filter(item => !item.workflowId && item.status === 'pending').length
  const queuedCount = history.filter(item => item.status === 'queued').length
  const [generationCount, setGenerationCount] = useState(1)
  const busy = runningCount + queuedCount > 0
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState('')
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('openRouterApiKey') || '')
  const [apiUrl, setApiUrl] = useState(() => localStorage.getItem('openRouterApiUrl') || '')
  const [settings, setSettings] = useState(storedSettings)
  const [showSettings, setShowSettings] = useState(false)
  const [galleryCount, setGalleryCount] = useState(0)
  const [postCount, setPostCount] = useState(0)
  const [libraryVersion, setLibraryVersion] = useState(0)
  const [selectedImageForPost, setSelectedImageForPost] = useState(null)
  const [queue] = useState(() => createGenerationQueue({
    limit: concurrency, save: saveGeneration, run: runGeneration, publish: recordHistory, onError: setError,
  }))
  const historyRef = useRef([])
  const activeGroup = generationGroup(history, activeGeneration)

  useEffect(() => {
    if (currentView === 'video-editor') setVideoVisited(true)
    if (currentView === 'video-generation') setVideoGenerationVisited(true)
    if (currentView === 'workflow') setWorkflowVisited(true)
  }, [currentView])
  useEffect(() => {
    const change = () => { setCurrentView(readView()); setProfileUsername(null) }
    window.addEventListener('hashchange', change)
    getGenerations().then(records => {
      const merged = [...historyRef.current, ...records.filter(record => !historyRef.current.some(item => item.id === record.id))]
      historyRef.current = merged; setHistory(merged)
    }).catch(err => setError(`History could not load: ${err.message}`))
    return () => { window.removeEventListener('hashchange', change); queue.cancelAll() }
  }, [])
  useEffect(() => {
    try { localStorage.setItem('settings', JSON.stringify(settings)) }
    catch { setError('Settings could not be saved. Check browser storage permissions.') }
  }, [settings])
  useEffect(() => {
    Promise.all([getImageCount(), getPostCount()]).then(([images, posts]) => { setGalleryCount(images); setPostCount(posts) })
      .catch(err => setError(`Library could not load: ${err.message}`))
  }, [currentView, libraryVersion])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  function navigate(view) { setProfileUsername(null); setCurrentView(view); location.hash = view }
  function animateImage(url, name) {
    setVideoSource({ url, name })
    navigate('video-generation')
  }
  function recordHistory(record) {
    const index = historyRef.current.findIndex(item => item.id === record.id)
    historyRef.current = index < 0 ? [record, ...historyRef.current] : historyRef.current.map(item => item.id === record.id ? record : item)
    setHistory(historyRef.current)
    setActiveGeneration(selected => selected?.id === record.id ? record : selected)
  }
  const handleImageUpload = (file, replaceFirstWhenFull = false) => {
    const id = crypto.randomUUID()
    const image = { id, file, preview: null }
    setUploadedImages(prev => {
      if (prev.length < MAX_REFERENCE_IMAGES) return [...prev, image]
      return replaceFirstWhenFull ? [image, ...prev.slice(1)] : prev
    })
    const reader = new FileReader()
    reader.onload = () => setUploadedImages(prev => prev.map(image => image.id === id ? { ...image, preview: reader.result } : image))
    reader.onerror = () => { setUploadedImages(prev => prev.filter(image => image.id !== id)); setError('Unable to read reference image') }
    reader.readAsDataURL(file)
  }
  async function runGeneration(record, signal, connection) {
    const references = await Promise.all(record.references.map(async image => {
      const response = await fetch(image.preview, { signal })
      if (!response.ok) throw new Error('Reference image could not be loaded')
      return new File([await response.blob()], image.name, { type: image.type })
    }))
    signal.throwIfAborted()
    const result = await generateImage(connection.key, parsePrompt(record.prompt), references, record.settings, connection.url, signal)
    signal.throwIfAborted()
    const completed = { ...record, status: 'completed', result }
    recordHistory(completed)
    try {
      recordHistory(await completeGeneration(record, result))
    } catch (err) {
      await saveGeneration(completed).catch(() => {})
      setError('Image generated, but its local copy could not be saved. ' + err.message + '. Download it now.')
    }
  }
  const handleGenerate = (additional = false, retry = null) => {
    if (!apiKey) { setShowSettings(true); setError('Add an OpenRouter API key to generate images.'); return }
    let source, records
    try {
      if (retry) {
        source = { ...retry, id: crypto.randomUUID(), groupId: undefined }
      } else if (additional) {
        if (!activeGeneration) return
        source = activeGeneration
      } else {
        if (!prompt.trim()) return
        if (uploadedImages.some(image => !image.preview)) { setError('Wait for reference images to finish loading.'); return }
        source = createGeneration(prompt, settings, uploadedImages)
      }
      const count = additional || retry ? 1 : generationCount
      records = createGenerationBatch(source, count, additional ? generationGroup(historyRef.current, source) : [])
    } catch (err) { setError(err.message); return }
    setError(null)
    queue.enqueue(records, { key: apiKey, url: apiUrl })
    if (!additional && (!busy || !activeGeneration)) {
      setActiveGeneration(historyRef.current.find(item => item.id === records[0].id))
    }
  }
  useEffect(() => {
    if (currentView !== 'generator') return
    function shortcut(event) {
      if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.repeat || document.querySelector('dialog[open]')) return
      if (event.target.closest('.json-value-input')) return
      event.preventDefault()
      if (prompt.trim()) handleGenerate()
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  })

  const handleSaveImage = async () => {
    if (!activeGeneration?.result) return
    try {
      await saveImage(activeGeneration.result, {
        generationId: activeGeneration.id, prompt: activeGeneration.prompt, settings: activeGeneration.settings,
        references: activeGeneration.references, timestamp: activeGeneration.timestamp,
      })
      setLibraryVersion(version => version + 1); setNotice('Saved to your library')
    } catch (err) { setError(`Unable to save image: ${err.message}`) }
  }
  const handleImportImage = async (image, outfit = false) => {
    try {
      const response = await fetch(image.imageUrl)
      if (!response.ok) throw new Error('Image could not be loaded')
      const blob = await response.blob()
      if (outfit) {
        setIncomingOutfit(new File([blob], 'Creation.' + blob.type.split('/')[1], { type: blob.type }))
        navigate('workflow')
        return
      }
      handleImageUpload(new File([blob], `reference-${image.id}.png`, { type: blob.type }), true)
      navigate('generator'); setNotice('Image added as a reference')
    } catch (err) { setError(err.message) }
  }
  const restoreGeneration = async record => {
    try {
      const references = await Promise.all(record.references.slice(0, MAX_REFERENCE_IMAGES).map(async image => {
        const blob = await (await fetch(image.preview)).blob()
        return { id: crypto.randomUUID(), label: image.label, file: new File([blob], image.name, { type: image.type }), preview: image.preview }
      }))
      setPrompt(record.prompt); setSettings(record.settings); setUploadedImages(references)
      navigate('generator'); setNotice('Original inputs restored')
    } catch (err) { setError(`Unable to restore inputs: ${err.message}`) }
  }
  const handleCreatePost = async (imageUrl, username, caption, tags = []) => {
    await createPost(imageUrl, username, caption, tags)
    setLibraryVersion(version => version + 1); setSelectedImageForPost(null); navigate('feed')
  }
  const changeCredential = (key, value, setter) => {
    setter(value)
    try { localStorage.setItem(key, value) } catch { setError('Connection settings could not be saved') }
  }

  return <div className={currentView === 'generator' ? 'app creating' : 'app'}>
    <header className="app-header">
      <div className="brand"><span className="brand-symbol" aria-hidden="true">◒</span><h1>Peel</h1><span className="subtitle">Creative studio</span></div>
      <button className="connection-button" onClick={() => setShowSettings(true)}><span className={`connection-dot ${apiKey ? 'ready' : ''}`} />{apiKey ? 'API key configured' : 'Connect OpenRouter'}<span>Settings</span></button>
    </header>
    <div className="app-container">
      <nav className="navigation-tabs" aria-label="Workspace">
        {views.map((view, index) => <button key={view} className={`nav-tab ${currentView === view ? 'active' : ''}`} aria-current={currentView === view ? 'page' : undefined} onClick={() => navigate(view)}>
          {['Create', 'Workflow', 'Library', 'Feed', 'Video', 'Image to Video'][index]}{view === 'gallery' && galleryCount > 0 && <span className="nav-count">{galleryCount}</span>}{view === 'feed' && postCount > 0 && <span className="nav-count">{postCount}</span>}
        </button>)}
      </nav>
      {error && <div className="error-message" role="alert">{error}<button aria-label="Dismiss error" onClick={() => setError(null)}>×</button></div>}
      {currentView === 'generator' && <main className={historyCollapsed ? 'main-content compact-history' : 'main-content'}>
        <aside className="left-panel">
          <SettingsPanel settings={settings} onChange={setSettings} apiKey={apiKey}>
            <JSONEditor value={prompt} onChange={setPrompt}
              undo={edits.index > 0 ? () => setEdits({ ...edits, index: edits.index - 1 }) : null}
              redo={edits.index < edits.values.length - 1 ? () => setEdits({ ...edits, index: edits.index + 1 }) : null} />
            <ImageUpload maxImages={MAX_REFERENCE_IMAGES} onImageUpload={handleImageUpload} uploadedImages={uploadedImages}
              onChange={setUploadedImages} onLibrary={() => navigate('gallery')}
              onClear={index => setUploadedImages(prev => prev.filter((_, i) => i !== index))} />
          </SettingsPanel>
          <div className="generate-section">
            <div className="batch-buttons">Images {[1,2,3,4].map(n => <button key={n} aria-pressed={generationCount === n} onClick={() => setGenerationCount(n)}>{n}</button>)}</div>
            <button onClick={() => handleGenerate()} disabled={!prompt.trim() || uploadedImages.some(image => !image.preview)} className="generate-button">
              {runningCount >= concurrency ? 'Queue' : 'Generate'} {generationCount === 1 ? 'image' : generationCount + ' images'}<kbd>Ctrl ↵</kbd>
            </button>
            {busy && <div className="queue-summary">
              <span role="status">{runningCount} running · {queuedCount} queued</span>
              <button onClick={queue.cancelAll}>Cancel all</button>
            </div>}
          </div>
        </aside>
        <section className="right-panel" aria-label="Image workspace">
          <ImageDisplay onCancel={queue.cancel} onWorkflow={() => handleImportImage({ imageUrl: activeGeneration.result.url }, true)}
            onRetry={() => handleGenerate(false, activeGeneration)} generatedImage={activeGeneration?.result} loading={activeGeneration?.status === 'pending'} generation={activeGeneration} onSave={handleSaveImage}
            generations={activeGroup} onSelect={setActiveGeneration} onGenerateAdditional={() => handleGenerate(true)} canGenerateAdditional={activeGroup.length < MAX_GENERATIONS}
            onImport={() => handleImportImage({ id: activeGeneration.id, imageUrl: activeGeneration.result.url })} onRestore={() => restoreGeneration(activeGeneration)}
            onAnimate={() => animateImage(activeGeneration.result.url, 'Generated image')} />
        </section>
        <GenerationHistory onCancel={queue.cancel} records={history} selectedId={activeGeneration?.id} onSelect={setActiveGeneration} onRestore={restoreGeneration}
          onImport={record => handleImportImage({ id: record.id, imageUrl: record.result.url })}
          onRetry={record => handleGenerate(false, record)} libraryVersion={libraryVersion}
          collapsed={historyCollapsed} onToggle={() => setHistoryCollapsed(!historyCollapsed)} />
      </main>}
      {currentView === 'gallery' && <Gallery onImport={handleImportImage} onAnimate={image => animateImage(image.imageUrl, image.title || 'Library image')} onNewPost={setSelectedImageForPost} refreshTrigger={libraryVersion} onChange={() => setLibraryVersion(version => version + 1)} />}
      {currentView === 'feed' && <Feed onUsernameClick={username => { setProfileUsername(username); setCurrentView('profile') }} refreshTrigger={libraryVersion} />}
      {currentView === 'profile' && <Profile username={profileUsername} onBack={() => navigate('feed')} />}
      <div hidden={currentView !== 'workflow'}>{workflowVisited && <PoseWorkflow incomingOutfit={incomingOutfit} onConsumeOutfit={() => setIncomingOutfit(null)} active={currentView === 'workflow'} apiKey={apiKey} apiUrl={apiUrl} settings={settings} onSettings={setSettings} history={history} onRecord={recordHistory} onConnect={() => setShowSettings(true)} onLibraryChange={() => setLibraryVersion(version => version + 1)} />}</div>
      <div hidden={currentView !== 'video-editor'}>{videoVisited && <VideoEditor />}</div>
      <div hidden={currentView !== 'video-generation'}>{videoGenerationVisited && <VideoGeneration apiKey={apiKey} source={videoSource} onSource={setVideoSource} onConnect={() => setShowSettings(true)} />}</div>
      {selectedImageForPost && <PostModal image={selectedImageForPost} onClose={() => setSelectedImageForPost(null)} onCreatePost={handleCreatePost} />}
    </div>
    {notice && <div className="toast" role="status">{notice}</div>}
    {showSettings && <Dialog title="Connection settings" onClose={() => setShowSettings(false)}>
      <p className="muted">Your key is stored in this browser and sent to the selected endpoint when you generate.</p>
      <label className="field-label" htmlFor="api-key">OpenRouter API key</label><input id="api-key" type="password" value={apiKey} autoComplete="off" onChange={e => changeCredential('openRouterApiKey', e.target.value, setApiKey)} placeholder="Enter your API key" />
      <label className="field-label" htmlFor="create-concurrency">Simultaneous images in Create</label>
      <select id="create-concurrency" value={concurrency} onChange={event => {
        const limit = concurrencyLimit(event.target.value)
        queue.setLimit(limit)
        setConcurrency(limit)
        try { localStorage.setItem('createConcurrency', String(limit)) }
        catch { setError('The concurrency limit could not be saved.') }
      }}>
        {Array.from({ length: MAX_CONCURRENCY }, (_, i) => <option key={i} value={i+1}>{i+1}</option>)}
      </select>
      <p className="muted">Extra images wait in order. Lowering the limit lets current requests finish. Keep this tab open while jobs run.</p>
      <details className="advanced-settings"><summary>Advanced connection</summary><label className="field-label" htmlFor="api-url">API endpoint</label><input id="api-url" type="url" value={apiUrl} onChange={e => changeCredential('openRouterApiUrl', e.target.value, setApiUrl)} placeholder="https://openrouter.ai/api/v1/images" /><p className="muted">Only use an endpoint you trust; it receives your API key and reference images.</p></details>
      <button className="generate-button" onClick={() => setShowSettings(false)}>Done</button>
    </Dialog>}
  </div>
}
export default App
