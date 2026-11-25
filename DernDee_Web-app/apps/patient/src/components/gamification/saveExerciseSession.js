import { persistSessionFromFrontend } from '@shared/services/sessionService.js'
import { isClinical, toSessionPayload } from '@shared/gamification/adapters/sessionRecord.js'

// The only place the exercise games reach the existing session pipeline. Device-driven sets become
// one `sessions` row (session_type 'muscle_game', details = the stepd.exercise.v1 record); sim or
// manual play is a demo and is never saved. Offline saves go through the existing outbox.
// Returns { status } for the summary chip: synced | queued | pending-online | demo | error.
export async function saveExerciseSession(record, { patientId } = {}) {
  if (!isClinical(record)) return { status: 'demo' }
  if (!patientId) return { status: 'error' }
  const endedAt = record.ended_at || new Date().toISOString()
  const startedAt = record.started_at || new Date(Date.parse(endedAt) - record.active_seconds * 1000).toISOString()
  try {
    const result = await persistSessionFromFrontend(toSessionPayload(record, { patientId, startedAt, endedAt }))
    return { status: result?.syncStatus || 'synced', sessionId: result?.sessionId || null }
  } catch (error) {
    console.error('Exercise session save failed', error)
    return { status: 'error' }
  }
}
