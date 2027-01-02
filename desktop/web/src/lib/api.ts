// Same hand-off as desktop/ui/skynet-backend-bridge.js: the shell passes address and token in the #fragment.
let url = ''
let token = ''

const hash = new URLSearchParams(location.hash.replace(/^#/, ''))
const query = new URLSearchParams(location.search)
if (hash.get('skapi') && hash.get('sktoken')) {
  sessionStorage.setItem('skynet.served', JSON.stringify({ url: hash.get('skapi'), token: hash.get('sktoken') }))
  history.replaceState(null, '', location.pathname + location.search)
}
const served = JSON.parse(sessionStorage.getItem('skynet.served') || 'null')
url = served?.url ?? query.get('api') ?? location.origin
token = served?.token ?? query.get('token') ?? ''

export function raw(path: string, init: RequestInit = {}) {
  return fetch(url + path, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  })
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await raw(path, init).catch(() => {
    throw new Error("Немає зв'язку з ядром")
  })
  const body = r.status === 204 ? null : await r.json().catch(() => null)
  if (!r.ok) throw new Error(body?.error?.message ?? `Помилка ядра ${r.status}`)
  return body as T
}

export const send = (method: string, data?: unknown): RequestInit => ({ method, body: data ? JSON.stringify(data) : undefined })

export type RunEvent = { kind: string; data: Record<string, string | boolean | undefined> }

/** Server-sent events with the Authorization header (EventSource cannot send one). */
export async function follow(runId: string, onEvent: (e: RunEvent) => void) {
  const r = await raw(`/runs/${runId}/events`)
  if (!r.ok || !r.body) throw new Error('Не вдалося отримати відповідь')
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return
    buffer += value
    const blocks = buffer.split('\n\n')
    buffer = blocks.pop() ?? ''
    for (const block of blocks) {
      const kind = /^event: (.*)$/m.exec(block)?.[1]
      const data = /^data: (.*)$/m.exec(block)?.[1]
      if (kind && data) onEvent({ kind, data: JSON.parse(data) })
    }
  }
}
