import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { createGenerationQueue, concurrencyLimit } from '../src/services/generationQueue.js'
import { createGeneration, createGenerationBatch } from '../src/services/generation.js'

function harness(limit) {
  const started = []
  const errors = []
  const history = new Map()
  const stored = new Map()
  const queue = createGenerationQueue({
    limit,
    save: async record => { stored.set(record.id, record) },
    publish: record => history.set(record.id, record),
    onError: error => errors.push(error),
    run: (record, signal, connection) => new Promise((resolve, reject) => {
      started.push({ record, signal, connection, resolve, reject })
      signal.addEventListener('abort', () => reject(signal.reason))
    }),
  })
  return { queue, started, history, stored, errors }
}

test('independent submissions share four slots and preserve queued inputs and connection', async () => {
  const { queue, started, history, stored } = harness()
  const first = createGenerationBatch(createGeneration('A', { model: 'A' }), 4)
  const refs = [{ file: { name: 'ref', type: 'image/png' }, preview: 'original' }]
  const settings = { model: 'B', seed: 10 }
  const next = createGenerationBatch(createGeneration('[B', settings, refs), 2)
  queue.enqueue(first, { key: 'first' })
  queue.enqueue(next, { key: 'second' })
  settings.seed = 99
  refs[0].preview = 'edited'
  await flush()
  assert.equal(started.length, 4)
  assert.equal(history.get(next[0].id).status, 'queued')
  assert.equal(stored.get(next[0].id).status, 'queued')
  started[3].resolve()
  await flush()
  const job = started[4]
  assert.equal(job.record.id, next[0].id)
  assert.equal(job.record.prompt, '[B')
  assert.equal(job.record.settings.seed, 10)
  assert.equal(job.record.references[0].preview, 'original')
  assert.equal(job.connection.key, 'second')
  assert.ok(job.record.startedAt)
  assert.equal('key' in stored.get(next[0].id), false)
  started[2].reject(new Error('provider unavailable'))
  await flush()
  assert.equal(history.get(first[2].id).status, 'failed')
  assert.equal(started[5].record.id, next[1].id)
  queue.cancelAll()
  await flush()
})

test('queued and running jobs cancel separately, and cancel all never starts waiting jobs', async () => {
  const { queue, started, stored, errors } = harness(1)
  const jobs = [1,2,3,4].map(id => ({ id }))
  queue.enqueue(jobs)
  await flush()
  queue.cancel(2)
  queue.cancel(1)
  await flush()
  assert.deepEqual(started.map(job => job.record.id), [1,3])
  assert.equal(stored.get(2).status, 'cancelled')
  assert.equal(stored.get(1).status, 'cancelled')
  queue.cancelAll()
  await flush()
  assert.equal(started.length, 2)
  assert.ok(jobs.every(job => stored.get(job.id).status === 'cancelled'))
  assert.deepEqual(errors, [])
})

test('limit changes fill free slots and never interrupt existing work', async () => {
  for (const invalid of [null, -1, 'bad', 9, 1.5]) assert.equal(concurrencyLimit(invalid), 4)
  assert.equal(concurrencyLimit('8'), 8)
  const { queue, started } = harness(1)
  queue.enqueue([1,2,3].map(id => ({ id })))
  queue.setLimit(2)
  await flush()
  assert.equal(started.length, 2)
  queue.setLimit(1)
  started[0].resolve()
  await flush()
  assert.equal(started[1].signal.aborted, false)
  assert.equal(started.length, 2)
  started[1].resolve()
  await flush()
  assert.equal(started.length, 3)
  started[2].resolve()
})

test('cancelling during the initial save prevents a provider request', async () => {
  const { queue, started, stored } = harness(1)
  queue.enqueue([{ id: 1 }, { id: 2 }])
  queue.cancelAll()
  await flush()
  assert.equal(started.length, 0)
  assert.equal(stored.get(1).status, 'cancelled')
  assert.equal(stored.get(2).status, 'cancelled')
})
