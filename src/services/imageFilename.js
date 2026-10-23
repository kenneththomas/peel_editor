export function imageFilename(record = {}) {
  // UTC and fixed-width fields keep filename order chronological across time zones.
  const date = new Date(record.timestamp)
  const timestamp = Number.isNaN(date.getTime()) ? '' : `${date.toISOString().replace(/[-:]/g, '').replace('T', '-').replace('.', '')}-`
  const id = String(record.id || 'image').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'image'
  return `${timestamp}peel-${id}.png`
}
