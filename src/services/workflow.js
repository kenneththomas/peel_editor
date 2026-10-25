import { parsePrompt } from './generation.js'

export const WORKFLOW_ID = 'pose-workflow'
export function newPose(name = 'New pose', prompt = '') {
  return { id: crypto.randomUUID(), name, prompt, count: 1, enabled: true }
}
export function newWorkflow() {
  return {
    id: WORKFLOW_ID, references: [], selectedId: null,
    outfit: { id: 'outfit', name: 'Create the outfit', prompt: '', count: 1 },
    poses: [newPose('Standing', 'Full body, standing, facing the camera. Preserve the person’s identity and exact outfit.'),
      newPose('Seated', 'Seated, looking over their shoulder. Preserve the person’s identity and exact outfit.')],
  }
}
export function createPoseSet(name, poses, id = crypto.randomUUID()) {
  if (!name.trim()) throw new Error('Give your pose set a name.')
  if (!poses.length) throw new Error('Add at least one pose to save a set.')
  return {
    id, name: name.trim(), timestamp: new Date().toISOString(),
    poses: poses.map(({ name, prompt, count, enabled }) => ({ name, prompt, count, enabled })),
  }
}
export function loadPoseSet(workflow, poseSet) {
  return { ...workflow, poses: poseSet.poses.map(pose => ({ ...pose, id: crypto.randomUUID() })) }
}
export function clearWorkflowResults(workflow, records) {
  const ids = new Set(records.filter(record => record.status !== 'pending').map(record => record.id))
  return {
    ...workflow,
    clearedResultIds: [...new Set([...(workflow.clearedResultIds || []), ...ids])],
    importedOutfits: (workflow.importedOutfits || []).filter(record => !ids.has(record.id)),
    selectedId: ids.has(workflow.selectedId) ? null : workflow.selectedId,
  }
}
export function createUploadedOutfit(file, dataUrl) {
  if (!file.type.startsWith('image/') || !dataUrl?.startsWith(`data:${file.type};base64,`)) {
    throw new Error('Choose a valid image file for your outfit.')
  }
  return {
    id: crypto.randomUUID(), stepId: 'outfit', stepName: 'Uploaded outfit', source: 'upload',
    filename: file.name, imageType: file.type, timestamp: new Date().toISOString(),
    status: 'completed', result: { url: dataUrl }, prompt: '', references: [],
    settings: { model: 'Uploaded image', seed: null },
  }
}
export function createWorkflowAttempts(step, settings, references, parentId = null, count = step.count) {
  if (!step.prompt.trim()) throw new Error(`Add a prompt for ${step.name}.`)
  parsePrompt(step.prompt)
  if (!Number.isInteger(count) || count < 1 || count > 4) throw new Error('Choose 1–4 generations per prompt.')
  if (!references.length || references.some(image => !image.preview)) throw new Error('Add a reference image and wait for it to load.')
  const groupId = crypto.randomUUID()
  return Array.from({ length: count }, (_, groupIndex) => ({
    id: crypto.randomUUID(), groupId, groupIndex, workflowId: WORKFLOW_ID, stepId: step.id,
    stepName: step.name, parentId, prompt: step.prompt, settings: { model: settings.model, seed: settings.seed ?? null },
    references: references.map(image => ({ ...image })), timestamp: new Date().toISOString(), status: 'pending',
  }))
}
export function retryWorkflowAttempt(record) {
  return { ...record, id: crypto.randomUUID(), retryOf: record.id, groupId: crypto.randomUUID(), groupIndex: 0, timestamp: new Date().toISOString(), status: 'pending',
    settings: { ...record.settings }, references: record.references.map(image => ({ ...image })),
    result: undefined, blob: undefined, error: undefined, completedAt: undefined }
}
