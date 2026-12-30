import { useEffect, useState } from 'react'
import './SettingsPanel.css'

const DEFAULT_MODEL = 'bytedance-seed/seedream-5-0-flash'

function SettingsPanel({ settings, onChange, apiKey, children }) {
  const [models, setModels] = useState([])

  useEffect(() => {
    let cancelled = false
    const headers = {}
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`

    fetch('https://openrouter.ai/api/v1/images/models', { headers })
      .then((response) => {
        if (!response.ok) throw new Error('Could not load image models')
        return response.json()
      })
      .then((result) => {
        if (!cancelled) setModels(Array.isArray(result.data) ? result.data : [])
      })
      .catch(() => {
        // The default remains selectable even when the model catalog is unavailable.
      })

    return () => { cancelled = true }
  }, [apiKey])

  const availableModels = [...models]
  if (!availableModels.some((model) => model.id === (settings.model || DEFAULT_MODEL))) {
    availableModels.unshift({ id: settings.model || DEFAULT_MODEL, name: settings.model === DEFAULT_MODEL ? 'Seedream 5.0 Flash' : (settings.model || DEFAULT_MODEL) })
  }


  const params = models.find(model => model.id === settings.model)?.supported_parameters
  const field = (key, title) => {
    const values = params?.[key]?.values || []
    if (!values.length && !settings[key]) return null
    return <label>{title}
      <select value={settings[key] || ''} onChange={e => onChange({ ...settings, [key]: e.target.value })}>
        <option value="">Auto</option>
        {settings[key] && !values.includes(settings[key]) && <option disabled>{settings[key]}</option>}
        {values.map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
  }
  return <div className="settings-panel">
    <label>Image model
      <select value={settings.model || DEFAULT_MODEL} onChange={e => onChange({ model: e.target.value, seed: null })}>
        {availableModels.map(model => <option key={model.id} value={model.id}>{model.name || model.id}</option>)}
      </select>
    </label>
    {children}
    <div className="size-fields">
      {field('aspect_ratio', 'Aspect ratio')}
      {field('resolution', 'Resolution')}
    </div>
    {(!params || params.seed || settings.seed != null) && <details className="seed-options">
      <summary>Advanced · Seed {settings.seed ?? 'random'}</summary>
      <div className="size-fields">
        <input type="number" aria-label="Seed" value={settings.seed ?? ''} placeholder="Random"
          onChange={e => onChange({ ...settings, seed: e.target.value ? parseInt(e.target.value, 10) : null })} />
        <button onClick={() => onChange({ ...settings, seed: Math.floor(Math.random() * 2147483647) })}>Roll</button>
        <button onClick={() => onChange({ ...settings, seed: null })}>Reset</button>
      </div>
    </details>}
  </div>
}
export default SettingsPanel
