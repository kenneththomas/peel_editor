import test from 'node:test'
import assert from 'node:assert/strict'
import { newWorkflow, createWorkflowAttempts, retryWorkflowAttempt, createPoseSet, loadPoseSet, createUploadedOutfit, clearWorkflowResults } from '../src/services/workflow.js'

test('clearing one result preserves other images and resets only a cleared outfit selection', () => {
  const outfit = createUploadedOutfit({ name: 'outfit.png', type: 'image/png' }, 'data:image/png;base64,outfit')
  const other = { ...outfit, id: 'other' }
  const workflow = { ...newWorkflow(), importedOutfits: [outfit, other], selectedId: outfit.id }
  const cleared = clearWorkflowResults(workflow, [other])
  assert.deepEqual(cleared.importedOutfits, [outfit])
  assert.equal(cleared.selectedId, outfit.id)
  const deselected = clearWorkflowResults(cleared, [outfit])
  assert.equal(deselected.selectedId, null)
  assert.deepEqual(deselected.importedOutfits, [])
  assert.equal(deselected.references, workflow.references)
  assert.equal(deselected.poses, workflow.poses)
  assert.equal(deselected.outfit, workflow.outfit)
  assert.equal(workflow.importedOutfits.length, 2)
})

test('clearing all results survives serialization, preserves pending work, and allows new attempts', () => {
  const records = [
    { id: 'old-outfit', status: 'completed', stepId: 'outfit', result: { url: 'outfit' } },
    { id: 'old-pose', status: 'completed', stepId: 'removed-pose', result: { url: 'pose' } },
    { id: 'failed', status: 'failed' },
    { id: 'running', status: 'pending' },
  ]
  const workflow = { ...newWorkflow(), selectedId: 'old-outfit', clearedResultIds: ['earlier'] }
  const cleared = JSON.parse(JSON.stringify(clearWorkflowResults(workflow, records)))
  assert.deepEqual(cleared.clearedResultIds, ['earlier', 'old-outfit', 'old-pose', 'failed'])
  assert.equal(cleared.selectedId, null)
  const newRecords = [...records, { id: 'new-result', status: 'completed' }]
  assert.deepEqual(newRecords.filter(record => !cleared.clearedResultIds.includes(record.id)).map(record => record.id), ['running', 'new-result'])
  assert.deepEqual(clearWorkflowResults(cleared, records).clearedResultIds, cleared.clearedResultIds)
  assert.equal(records[0].result.url, 'outfit')
})

test('outfit and pose attempts snapshot their own source, prompt, settings, and count', () => {
  const workflow = newWorkflow()
  workflow.outfit.prompt = 'Put them in a blue suit'
  workflow.outfit.count = 3
  const references = [{ name: 'person.png', type: 'image/png', preview: 'original-person' }]
  const settings = { model: 'test/model', seed: 7 }
  const outfits = createWorkflowAttempts(workflow.outfit, settings, references)
  assert.equal(outfits.length, 3)
  assert.equal(new Set(outfits.map(record => record.id)).size, 3)
  assert.ok(outfits.every(record => record.parentId === null && record.stepId === 'outfit'))
  const pose = { ...workflow.poses[0], count: 2 }
  const selected = { name: 'chosen-outfit.png', type: 'image/png', preview: 'chosen-outfit' }
  const poses = createWorkflowAttempts(pose, settings, [selected], outfits[1].id)
  selected.preview = 'different-outfit'; settings.model = 'changed'; pose.prompt = 'Changed pose'
  assert.equal(poses.length, 2)
  assert.ok(poses.every(record => record.parentId === outfits[1].id && record.references[0].preview === 'chosen-outfit'))
  assert.equal(poses[0].settings.model, 'test/model')
  assert.notEqual(poses[0].prompt, pose.prompt)
  references[0].preview = 'changed-person'
  assert.equal(outfits[0].references[0].preview, 'original-person')
})

test('redo preserves the original pose source and does not retain previous result or failure state', () => {
  const workflow = newWorkflow()
  const [record] = createWorkflowAttempts(workflow.poses[0], { model: 'test/model' }, [{ preview: 'outfit-A' }], 'outfit-A-id')
  const retry = retryWorkflowAttempt({ ...record, status: 'failed', error: 'Failure', result: { url: 'old' }, blob: new Blob(), completedAt: 'old' })
  assert.notEqual(retry.id, record.id)
  assert.equal(retry.retryOf, record.id)
  assert.notEqual(retry.groupId, record.groupId)
  assert.equal(retry.parentId, 'outfit-A-id')
  assert.deepEqual(retry.references, record.references)
  assert.notEqual(retry.references, record.references)
  assert.equal(retry.status, 'pending')
  assert.equal(retry.result, undefined)
  assert.equal(retry.blob, undefined)
  assert.equal(retry.error, undefined)
  assert.equal(retry.completedAt, undefined)
})

test('invalid or incomplete steps fail before requests are queued', () => {
  const workflow = newWorkflow()
  const reference = [{ preview: 'person' }]
  const step = { ...workflow.outfit, prompt: 'Outfit' }
  assert.throws(() => createWorkflowAttempts(workflow.outfit, {}, reference), /Add a prompt/)
  assert.throws(() => createWorkflowAttempts({ ...step, prompt: '{bad' }, {}, reference), SyntaxError)
  for (const count of [0, 5, 1.5, NaN]) assert.throws(() => createWorkflowAttempts({ ...step, count }, {}, reference), /1–4/)
  assert.throws(() => createWorkflowAttempts(step, {}, []), /reference image/)
  assert.throws(() => createWorkflowAttempts(step, {}, [{ preview: null }]), /reference image/)
})

test('pose sets retain reusable inputs without carrying identity or generation history', () => {
  const workflow = newWorkflow()
  workflow.poses[1].count = 3
  workflow.poses[1].enabled = false
  workflow.poses[0].result = 'must not save'
  const saved = createPoseSet('  Lookbook  ', workflow.poses)
  assert.equal(saved.name, 'Lookbook')
  assert.deepEqual(saved.poses.map(pose => [pose.name, pose.count, pose.enabled]), [['Standing', 1, true], ['Seated', 3, false]])
  assert.equal(saved.poses[0].id, undefined)
  assert.equal(saved.poses[0].result, undefined)
  workflow.poses[0].prompt = 'Edited after saving'
  assert.notEqual(saved.poses[0].prompt, workflow.poses[0].prompt)
  const current = { ...workflow, selectedId: 'chosen-outfit', references: [{ preview: 'original' }] }
  const loaded = loadPoseSet(current, saved)
  assert.equal(loaded.selectedId, current.selectedId)
  assert.equal(loaded.references, current.references)
  assert.equal(loaded.outfit, current.outfit)
  assert.notEqual(loaded.poses[0].id, workflow.poses[0].id)
  assert.notEqual(loaded.poses[0].id, loadPoseSet(current, saved).poses[0].id)
  loaded.poses[0].prompt = 'Edited after loading'
  assert.notEqual(saved.poses[0].prompt, loaded.poses[0].prompt)
  assert.equal(createPoseSet('Updated', loaded.poses, saved.id).id, saved.id)
  assert.throws(() => createPoseSet(' ', workflow.poses), /name/)
  assert.throws(() => createPoseSet('Empty', []), /at least one pose/)
})

test('uploaded outfits can directly parent pose requests without a generated base', () => {
  const file = { name: 'my-outfit.webp', type: 'image/webp' }
  const dataUrl = 'data:image/webp;base64,outfit'
  const outfit = createUploadedOutfit(file, dataUrl)
  assert.equal(outfit.status, 'completed')
  assert.equal(outfit.source, 'upload')
  assert.equal(outfit.stepId, 'outfit')
  assert.equal(outfit.filename, file.name)
  assert.equal(outfit.result.url, dataUrl)
  const [pose] = createWorkflowAttempts(newWorkflow().poses[0], { model: 'test/model' }, [{ name: outfit.filename, type: outfit.imageType, preview: outfit.result.url }], outfit.id)
  assert.equal(pose.parentId, outfit.id)
  assert.equal(pose.references[0].preview, dataUrl)
  assert.equal(pose.references[0].type, 'image/webp')
  assert.equal(pose.settings.model, 'test/model')
  assert.throws(() => createUploadedOutfit({ name: 'text.txt', type: 'text/plain' }, 'data:text/plain;base64,a'), /valid image/)
  assert.throws(() => createUploadedOutfit(file, 'https://example.com/image.webp'), /valid image/)
})
