export const DEFAULT_CONCURRENCY = 4
export const MAX_CONCURRENCY = 8

export function concurrencyLimit(value) {
  const limit = Number(value)
  return Number.isInteger(limit) && limit >= 1 && limit <= MAX_CONCURRENCY ? limit : DEFAULT_CONCURRENCY
}

// A queue belongs to one Create workspace. Credentials stay in memory with the job.
export function createGenerationQueue({ limit, save, run, publish, onError }) {
  let capacity = concurrencyLimit(limit)
  const waiting = []
  const running = new Map()

  async function finish(job, error) {
    const cancelled = job.controller.signal.aborted
    const record = {
      ...job.record, status: cancelled ? 'cancelled' : 'failed',
      error: cancelled ? 'Request cancelled' : error.message || 'Generation failed',
    }
    publish(record)
    if (!cancelled) onError(record.error)
    await job.saved
    try { await save(record) }
    catch (err) { onError('Could not save generation history. ' + err.message) }
  }

  async function start(job) {
    const { controller, connection } = job
    job.record = { ...job.record, status: 'pending', startedAt: new Date().toISOString() }
    const record = job.record
    running.set(record.id, job)
    publish(record)
    try {
      const saveError = await job.saved
      if (saveError) throw saveError
      controller.signal.throwIfAborted()
      await save(record)
      controller.signal.throwIfAborted()
      await run(record, controller.signal, connection)
    } catch (err) {
      await finish(job, err)
    } finally {
      running.delete(record.id)
      drain()
    }
  }

  function drain() {
    while (waiting.length && running.size < capacity) void start(waiting.shift())
  }

  function cancel(id) {
    const index = waiting.findIndex(job => job.record.id === id)
    if (index < 0) {
      running.get(id)?.controller.abort()
      return
    }
    const [job] = waiting.splice(index, 1)
    job.controller.abort()
    void finish(job)
  }

  return {
    enqueue(records, connection) {
      for (const source of records) {
        const record = { ...source, status: 'queued' }
        const controller = new AbortController()
        // Persist waiting jobs immediately. Serialize subsequent writes for each ID.
        const saved = running.size >= capacity ? save(record).then(() => null, err => err) : null
        waiting.push({ record, controller, connection, saved })
        if (saved) publish(record)
        drain()
      }
    },
    setLimit(value) {
      capacity = concurrencyLimit(value)
      drain()
    },
    cancel,
    cancelAll() {
      for (const job of waiting.slice()) cancel(job.record.id)
      for (const job of running.values()) job.controller.abort()
    },
  }
}
