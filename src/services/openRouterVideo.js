import { blobToDataUrl } from './gallery.js'

const endpoint = 'https://openrouter.ai/api/v1/videos'
const pollInterval = 30_000
const pollTimeout = 30 * 60_000

function authHeaders(apiKey) {
  return { Authorization: `Bearer ${apiKey}` }
}

async function checkResponse(response) {
  if (response.ok) return response
  const data = await response.json().catch(() => null)
  const message = data?.error?.message || data?.error || data?.message
  throw new Error(typeof message === 'string' ? message : `OpenRouter request failed (${response.status})`)
}

export async function listFrameVideoModels(apiKey, signal) {
  const response = await checkResponse(await fetch(`${endpoint}/models`, { headers: authHeaders(apiKey), signal }))
  const { data } = await response.json()
  return data.filter(model => model.supported_frame_images?.includes('first_frame'))
}

export async function submitVideo(apiKey, source, options, signal) {
  let frame = source.url
  if (!frame?.startsWith('data:image/')) {
    let file = source.file
    if (!file) {
      const response = await fetch(frame, { signal })
      if (!response.ok) throw new Error('Unable to load the first frame')
      file = await response.blob()
    }
    if (!file.type.startsWith('image/')) throw new Error('Choose an image for the first frame')
    frame = await blobToDataUrl(file)
  }

  const response = await checkResponse(await fetch(endpoint, {
    method: 'POST',
    headers: { ...authHeaders(apiKey), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...options,
      frame_images: [{ type: 'image_url', image_url: { url: frame }, frame_type: 'first_frame' }],
    }),
    signal,
  }))
  const { id } = await response.json()
  if (typeof id !== 'string' || !id) throw new Error('OpenRouter returned no video job ID')
  return id
}

function waitToPoll(signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, pollInterval)
    function abort() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

export async function waitForVideo(apiKey, id, onStatus, signal) {
  const jobUrl = `${endpoint}/${encodeURIComponent(id)}`
  const request = { headers: authHeaders(apiKey), signal }
  const deadline = Date.now() + pollTimeout
  while (Date.now() < deadline) {
    const response = await checkResponse(await fetch(jobUrl, request))
    const job = await response.json()
    onStatus(job.status)
    switch (job.status) {
      case 'completed': {
        const content = await checkResponse(await fetch(`${jobUrl}/content`, request))
        return content.blob()
      }
      case 'failed':
      case 'cancelled':
      case 'expired':
        throw new Error(job.error?.message || job.error || `Video generation ${job.status}`)
      case 'pending':
      case 'in_progress':
        await waitToPoll(signal)
        break
      default:
        throw new Error('OpenRouter returned an unknown video job status')
    }
  }
  throw new Error('Timed out waiting for OpenRouter. Check the same job again to resume.')
}
