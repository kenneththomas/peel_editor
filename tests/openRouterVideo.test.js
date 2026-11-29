import assert from 'node:assert/strict'
import test from 'node:test'
import { listFrameVideoModels, submitVideo, waitForVideo } from '../src/services/openRouterVideo.js'

const endpoint = 'https://openrouter.ai/api/v1/videos'

test('image-to-video only lists first-frame models and submits the selected image as the first frame', async t => {
  const model = { id: 'test/animate', supported_frame_images: ['first_frame', 'last_frame'] }
  const frame = 'data:image/png;base64,AA=='
  const settings = { model: model.id, prompt: 'Pan left', duration: 4 }
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(request.headers.Authorization, 'Bearer test-key')
    if (url === `${endpoint}/models`) return Response.json({ data: [
      { id: 'test/text-only', supported_frame_images: null },
      { id: 'test/last-only', supported_frame_images: ['last_frame'] },
      model,
    ] })

    assert.equal(url, endpoint)
    assert.equal(request.method, 'POST')
    assert.deepEqual(JSON.parse(request.body), {
      ...settings,
      frame_images: [{ type: 'image_url', image_url: { url: frame }, frame_type: 'first_frame' }],
    })
    return Response.json({ id: 'job-1', polling_url: 'https://other.example/job-1' }, { status: 202 })
  })
  const { signal } = new AbortController()

  assert.deepEqual(await listFrameVideoModels('test-key', signal), [model])
  assert.equal(await submitVideo('test-key', { url: frame }, settings, signal), 'job-1')
  assert.equal(fetchMock.mock.callCount(), 2)
})

test('polls through queued and in-progress states and downloads video with authorization', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const statuses = ['pending', 'in_progress', 'completed']
  const received = []
  const jobUrl = `${endpoint}/job-1`
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(request.headers.Authorization, 'Bearer test-key')
    if (url === jobUrl) return Response.json({ status: statuses.shift() })
    assert.equal(url, `${jobUrl}/content`)
    return new Response('video bytes', { headers: { 'Content-Type': 'video/mp4' } })
  })
  const { signal } = new AbortController()
  const video = waitForVideo('test-key', 'job-1', status => received.push(status), signal)

  for (let index = 0; index < 2; index++) {
    await new Promise(resolve => setImmediate(resolve))
    t.mock.timers.tick(30_000)
  }
  const blob = await video
  assert.deepEqual(received, ['pending', 'in_progress', 'completed'])
  assert.equal(blob.type, 'video/mp4')
  assert.equal(await blob.text(), 'video bytes')
})

test('surfaces a terminal provider error without downloading content', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'failed', error: 'Unsupported image' }))
  const { signal } = new AbortController()
  await assert.rejects(waitForVideo('test-key', 'job-1', () => {}, signal), /Unsupported image/)
  assert.equal(fetchMock.mock.callCount(), 1)
})
