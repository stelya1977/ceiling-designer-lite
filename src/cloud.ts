import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient, type Session } from '@supabase/supabase-js'
import {canProbeQuietly,unchangedRevision} from './cloudSyncCheck'

// The publishable key is intended for browser use. Row-level security is required.
export const supabase = createClient(
  'https://geusdieajvcnuzgbaygj.supabase.co',
  'sb_publishable_kwJarKeqWLeGlSgVU8ToIA_MUHUHHnb'
)
const META = 'nsk-ceiling-cloud-v1'
type Workspace<P, C> = { projects: P[]; catalog: C[] }
type Remote<P, C> = Workspace<P, C> & { revision: number; updated_at: string }
type JobSync = { project_id: string; payload: unknown; balance: number; total: number; final: number }
type Meta = { uid: string; revision: number; fingerprint: string }
type Conflict = { revision: number | null }

// Stable across JSONB object-key reordering. Metadata does not duplicate large photos.
function fingerprint(value: unknown): string {
  const s = JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
  let a = 2166136261, b = 0x9e3779b9
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 16777619)
    b = Math.imul(b ^ s.charCodeAt(i), 2246822519)
  }
  return `${s.length}:${a >>> 0}:${b >>> 0}`
}
function readMeta(): Meta | null {
  try { return JSON.parse(localStorage.getItem(META) || 'null') } catch { return null }
}
function errorText(e: unknown): string {
  return e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)
}

export function useCloud<P, C>(workspace: Workspace<P, C>, apply: (w: Workspace<P, C>) => void, pristine: (w: Workspace<P, C>) => boolean, buildJob: (p: P) => JobSync) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState('Локальний режим')
  const statusRef = useRef(status); statusRef.current = status
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [busy, setBusy] = useState(false)
  const current = useRef(workspace)
  current.current = workspace
  const applyRef = useRef(apply); applyRef.current = apply
  const pristineRef = useRef(pristine); pristineRef.current = pristine
  const buildJobRef = useRef(buildJob); buildJobRef.current = buildJob
  const owner = useRef<string | null>(null)
  const meta = useRef<Meta | null>(readMeta())
  const pendingConflict = useRef<Conflict | null>(null)
  const running = useRef(false)
  const probing = useRef(false)
  const generation = useRef(0)

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      const uid = next?.user.id ?? null
      if (owner.current !== uid) {
        owner.current = uid; generation.current++
        pendingConflict.current = null; setConflict(null); setError('')
        setStatus(uid ? 'Очікування синхронізації…' : 'Локальний режим')
      }
      setSession(next); setReady(true)
    })
    return () => subscription.unsubscribe()
  }, [])

  const sync = useCallback(async (choice?: 'local' | 'cloud', refreshJobs = false) => {
    const uid = owner.current, epoch = generation.current
    if (!uid || running.current || (pendingConflict.current && !choice)) return
    if (!navigator.onLine) { setStatus('Офлайн · зміни залишаються на пристрої'); return }
    running.current = true; setBusy(true); setStatus('Синхронізація…'); setError('')
    const valid = () => owner.current === uid && generation.current === epoch
    const mark = (w: Workspace<P,C>, revision: number) => {
      const next = { uid, revision, fingerprint: fingerprint(w) }
      meta.current = next
      try { localStorage.setItem(META, JSON.stringify(next)) } catch { /* memory still holds the baseline */ }
    }
    const raise = (row: Remote<P,C> | null) => {
      const next = { revision: row?.revision ?? null }
      pendingConflict.current = next; setConflict(next); setStatus('Потрібно вибрати версію даних')
    }
    const finish = () => {
      pendingConflict.current = null; setConflict(null); setStatus('Синхронізовано')
    }
    try {
      const access = await supabase.from('ceiling_admins').select('user_id').eq('user_id',uid).maybeSingle()
      if (!valid()) return
      if (access.error || !access.data) throw new Error('Синхронізація доступна лише власнику')
      const result = await supabase.from('ceiling_workspace').select('projects,catalog,revision,updated_at').eq('user_id', uid).maybeSingle()
      if (!valid()) return
      if (result.error) throw result.error
      const remote = result.data as Remote<P,C> | null
      if (remote && (!Array.isArray(remote.projects) || !Array.isArray(remote.catalog) || !Number.isSafeInteger(remote.revision))) throw new Error('Некоректний формат даних у базі')
      const local = current.current, localHash = fingerprint(local)
      const makeJob = buildJobRef.current
      const cloud = remote ? { projects: remote.projects, catalog: remote.catalog } : null
      const baseline = meta.current?.uid === uid ? meta.current : null
      const same = cloud !== null && fingerprint(cloud) === localHash
      const differentAccount = !!meta.current && meta.current.uid !== uid
      if (choice && pendingConflict.current?.revision !== (remote?.revision ?? null)) { raise(remote); return }
      const receive = () => {
        if (!cloud || !remote) throw new Error('У хмарі поки немає даних')
        // Persist before replacing the live state. If storage is full, retain local data.
        applyRef.current(cloud); current.current = cloud
        mark(cloud, remote.revision); finish()
      }
      if (choice === 'cloud') { receive(); return }
      if (!choice && same && remote) {
        if (!refreshJobs) { mark(local, remote.revision); finish(); return }
        // The same cloud revision is safe to refresh even after a local metadata reset.
      }
      if (!choice && !same) {
        if (differentAccount) { raise(remote); return }
        if (remote && !baseline) {
          if (pristineRef.current(local)) receive(); else raise(remote)
          return
        }
        if (remote && baseline) {
          const dirty = localHash !== baseline.fingerprint
          if (remote.revision !== baseline.revision) {
            if (dirty) raise(remote); else receive()
            return
          }
          if (!dirty && !refreshJobs) { finish(); return }
        }
        if (!remote && baseline) { raise(null); return }
      }
      if (choice === 'local' && remote) {
        type WorkflowState = { id?: string; completedAt?: string; workerReceiptId?: string; finalPayment?: number }
        const localById = new Map((local.projects as WorkflowState[]).map(p => [p.id,p]))
        const lostCompletion = (remote.projects as WorkflowState[]).some(p => {
          const next = localById.get(p.id)
          return (!!p.completedAt && !next?.completedAt) || (!!p.workerReceiptId && next?.workerReceiptId !== p.workerReceiptId)
        })
        if (lostCompletion) throw new Error('У хмарі вже завершено монтаж або зафіксовано оплату. Спочатку обери хмарну версію; не перезаписуй завершені завдання застарілими даними.')
      }
      const revision = remote ? remote.revision + 1 : 1
      const payload = { projects: local.projects, catalog: local.catalog, revision, updated_at: new Date().toISOString() }
      let saved
      if (remote) {
        const jobs = await supabase.from('ceiling_jobs').select('project_id').eq('owner_id', uid)
        if (!valid()) return
        if (jobs.error) throw jobs.error
        const ids = new Set((jobs.data || []).map(j => j.project_id))
        const jobUpdates = local.projects.filter(p => ids.has((p as {id?: string}).id)).map(makeJob)
        saved = await supabase.rpc('ceiling_save_workspace_jobs_h1', {
          p_revision: remote.revision, p_projects: local.projects, p_catalog: local.catalog,
          p_jobs: jobUpdates
        }).maybeSingle()
      } else {
        saved = await supabase.from('ceiling_workspace').insert({ user_id: uid, ...payload }).select('revision').single()
      }
      if (!valid()) return
      if (saved.error?.code === '23505' || (!saved.error && !saved.data)) {
        setStatus('Дані змінилися на іншому пристрої · повторна перевірка'); return
      }
      if (saved.error) throw saved.error
      mark(local, revision); finish()
    } catch (e) {
      if (valid()) { setError(errorText(e)); setStatus('Не синхронізовано · локальні дані збережено за наявності місця') }
    } finally { running.current = false; setBusy(false) }
  }, [])

  // A routine check is read-only. It must not toggle busy/status or reload data
  // when the server still has the same revision. Actual changes use the existing
  // full synchronization path, including conflict checks and optimistic writes.
  const check = useCallback(async () => {
    const uid = owner.current, epoch = generation.current
    if (!uid || running.current || probing.current || pendingConflict.current) return
    const baseline = meta.current
    if (!navigator.onLine || !baseline || !canProbeQuietly(statusRef.current,uid,baseline,fingerprint(current.current))) {
      await sync(); return
    }
    probing.current = true
    let needsSync = false
    try {
      const [access, result] = await Promise.all([
        supabase.from('ceiling_admins').select('user_id').eq('user_id',uid).maybeSingle(),
        supabase.from('ceiling_workspace').select('revision').eq('user_id',uid).maybeSingle()
      ])
      if (owner.current !== uid || generation.current !== epoch) return
      if (running.current || pendingConflict.current || meta.current !== baseline) return
      needsSync = !navigator.onLine || !!access.error || !access.data || !!result.error ||
        !unchangedRevision(result.data?.revision,baseline.revision) ||
        !canProbeQuietly(statusRef.current,uid,baseline,fingerprint(current.current))
    } catch {
      needsSync = owner.current === uid && generation.current === epoch
    } finally { probing.current = false }
    if (needsSync && owner.current === uid && generation.current === epoch) await sync()
  }, [sync])

  const uid = session?.user.id
  useEffect(() => {
    if (!uid) return
    void sync()
    const tick = window.setInterval(() => { void check() }, 15000)
    const wake = () => { void check() }
    const offline = () => setStatus('Офлайн · зміни залишаються на пристрої')
    window.addEventListener('online', wake); window.addEventListener('focus', wake); window.addEventListener('offline', offline)
    return () => { window.clearInterval(tick); window.removeEventListener('online', wake); window.removeEventListener('focus', wake); window.removeEventListener('offline', offline) }
  }, [uid, sync, check])
  useEffect(() => {
    if (!uid) return
    const timer = window.setTimeout(() => { void check() }, 900)
    return () => window.clearTimeout(timer)
  }, [workspace.projects, workspace.catalog, uid, check])

  async function login(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) throw error
  }
  async function logout() {
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) throw error
  }
  return { session, ready, status, error, conflict, busy, sync, login, logout }
}
