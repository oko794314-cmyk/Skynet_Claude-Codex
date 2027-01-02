import { AppWindow, ArrowUp, Check, Cpu, Flower2, Search, ShieldAlert, Square, Volume2, VolumeX, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatedCircularProgressBar } from '@/components/magicui/animated-circular-progress-bar'
import { BorderBeam } from '@/components/magicui/border-beam'
import { DotPattern } from '@/components/magicui/dot-pattern'
import { MagicCard } from '@/components/magicui/magic-card'
import { api, follow, send } from '@/lib/api'
import { cn } from '@/lib/utils'

type Stats = { cpu_percent: number; ram: Meter; disk: Meter; gpu: { percent: number; temp_c: number } | null; ping_ms: number | null }
type Meter = { used_gb: number; total_gb: number; percent: number }
type Volume = { level: number; muted: boolean }
type Task = { id: string; title: string; at: string | null; done: boolean }
type Ability = { id: string; title: string; what: string; why?: string }
type Caps = { can: Ability[]; cannot: Ability[]; models: { role: string; model: string; local: boolean; waiting_for_key?: string | null }[] }
type App = { id: string; name: string }

/** Loads a value and reloads it every `every` ms while the window is visible. */
function useLive<T>(path: string, every = 0) {
  const [value, setValue] = useState<T | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      setValue(await api<T>(path))
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [path])
  useEffect(() => {
    load()
    if (!every) return
    const timer = setInterval(() => document.hidden || load(), every)
    return () => clearInterval(timer)
  }, [load, every])
  return { value, error, load, setValue }
}

function Card({ title, aside, className, children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <MagicCard className={cn('animate-rise rounded-2xl', className)} gradientColor="#23233a" gradientFrom="#7c6cff" gradientTo="#38d6c8">
      <section className="relative flex h-full flex-col gap-3 p-5">
        <header className="flex items-center justify-between gap-3">
          <h2 className="m-0 text-sm font-semibold text-zinc-300">{title}</h2>
          {aside}
        </header>
        {children}
      </section>
    </MagicCard>
  )
}

const Muted = ({ children }: { children: ReactNode }) => <p className="m-0 text-sm text-zinc-500">{children}</p>

type Step = { label: string; state: 'run' | 'ok' | 'fail' }

function Ask({ model }: { model: string }) {
  const [text, setText] = useState('')
  const [steps, setSteps] = useState<Step[]>([])
  const [answer, setAnswer] = useState('')
  const [status, setStatus] = useState('')
  const [approval, setApproval] = useState<{ id: string; label: string } | null>(null)
  const [run, setRun] = useState('')
  const history = useRef<{ role: string; content: string }[]>([])

  async function submit(question: string) {
    if (!question.trim() || run || !model) return
    setText('')
    setSteps([])
    setAnswer('')
    setStatus('Думаю')
    history.current.push({ role: 'user', content: question })
    setRun('starting')
    try {
      const started = await api<{ id: string }>('/runs', send('POST', { model, messages: history.current.slice(-10) }))
      setRun(started.id)
      await follow(started.id, ({ kind, data }) => {
        if (kind === 'agent.status') setStatus(String(data.label))
        if (kind === 'tool.started') setSteps((s) => [...s, { label: String(data.label), state: 'run' }])
        if (kind === 'tool.finished')
          setSteps((s) => {
            const i = s.findLastIndex((x) => x.label === data.label && x.state === 'run')
            return s.map((x, j) => (j === i ? { ...x, state: data.ok ? 'ok' : 'fail' } : x))
          })
        if (kind === 'approval.requested') setApproval({ id: String(data.id), label: String(data.label) })
        if (kind === 'approval.resolved') setApproval(null)
        if (kind === 'message.completed') {
          setAnswer(String(data.text))
          history.current.push({ role: 'assistant', content: String(data.text) })
        }
        if (kind === 'error') setAnswer(String(data.message))
      })
    } catch (e) {
      setAnswer((e as Error).message)
    } finally {
      setRun('')
      setStatus('')
      setApproval(null)
    }
  }

  const decide = (approved: boolean) =>
    approval && api(`/runs/${run}/approvals/${approval.id}`, send('POST', { approved })).then(() => setApproval(null))

  return (
    <div className="animate-rise flex flex-col gap-3">
      <form
        className="relative flex items-center gap-2 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/80 p-2 pl-5"
        onSubmit={(e) => {
          e.preventDefault()
          submit(text)
        }}
      >
        <input
          autoFocus
          aria-label="Що зробити"
          className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none placeholder:text-zinc-500"
          placeholder="Що зробити? Напиши своїми словами"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {run ? (
          <button type="button" aria-label="Зупинити" className="grid size-10 place-items-center rounded-xl border-0 bg-red-500/20 text-red-300"
            onClick={() => api(`/runs/${run}/cancel`, send('POST')).catch(() => {})}>
            <Square size={16} />
          </button>
        ) : (
          <button aria-label="Надіслати" disabled={!text.trim() || !model} className="grid size-10 place-items-center rounded-xl border-0 bg-violet-500 text-white">
            <ArrowUp size={18} />
          </button>
        )}
        {run && <BorderBeam size={90} duration={5} colorFrom="#7c6cff" colorTo="#38d6c8" />}
      </form>
      {(status || steps.length > 0 || answer || approval) && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5" aria-live="polite">
          {steps.map((s, i) => (
            <div key={i} className="flex items-center gap-2 py-0.5 text-sm text-zinc-400">
              {s.state === 'ok' ? <Check size={14} className="text-emerald-400" /> : s.state === 'fail' ? <X size={14} className="text-red-400" /> : <span className="size-2 animate-pulse rounded-full bg-violet-400" />}
              {s.label}
            </div>
          ))}
          {run && !approval && <Muted>{status}…</Muted>}
          {approval && (
            <div className="mt-2 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
              <ShieldAlert size={18} className="text-amber-300" />
              <span className="min-w-0 flex-1 text-sm break-words whitespace-pre-wrap">{approval.label}</span>
              <button className="rounded-lg border-0 bg-emerald-500 px-4 py-1.5 text-sm font-semibold text-black" onClick={() => decide(true)}>Дозволити</button>
              <button className="rounded-lg border border-zinc-700 bg-transparent px-4 py-1.5 text-sm text-zinc-200" onClick={() => decide(false)}>Ні</button>
            </div>
          )}
          {answer && <p className="m-0 mt-2 leading-relaxed whitespace-pre-wrap">{answer}</p>}
        </div>
      )}
    </div>
  )
}

function Ring({ label, percent, note }: { label: string; percent: number; note: string }) {
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <AnimatedCircularProgressBar className="size-20 text-base" value={Math.round(percent)} gaugePrimaryColor={percent > 90 ? '#f87171' : '#7c6cff'} gaugeSecondaryColor="#26262f" />
      <span className="text-sm">{label}</span>
      <span className="text-xs text-zinc-500">{note}</span>
    </div>
  )
}

function Pc() {
  const { value: s, error } = useLive<Stats>('/system/stats', 3000)
  const gb = (m: Meter) => `${m.used_gb.toFixed(0)} з ${m.total_gb.toFixed(0)} ГБ`
  return (
    <Card title="Стан ПК" className="lg:col-span-2" aside={s?.ping_ms != null && <span className="text-xs text-zinc-500">мережа {s.ping_ms} мс</span>}>
      {s ? (
        <div className="flex flex-wrap justify-around gap-4">
          <Ring label="Процесор" percent={s.cpu_percent} note="зараз" />
          <Ring label="Пам'ять" percent={s.ram.percent} note={gb(s.ram)} />
          <Ring label="Диск C:" percent={s.disk.percent} note={`вільно ${(s.disk.total_gb - s.disk.used_gb).toFixed(0)} ГБ`} />
          {s.gpu && <Ring label="Відеокарта" percent={s.gpu.percent} note={`${s.gpu.temp_c} °C`} />}
        </div>
      ) : <Muted>{error || 'Завантаження…'}</Muted>}
    </Card>
  )
}

function Sound() {
  const { value: v, error, setValue } = useLive<Volume>('/system/volume', 5000)
  const put = (body: Partial<Volume>) => api<Volume>('/system/volume', send('PUT', body)).then(setValue).catch(() => {})
  return (
    <Card title="Гучність" aside={v && <span className="text-sm tabular-nums">{Math.round(v.level * 100)}%</span>}>
      {v ? (
        <div className="flex items-center gap-3">
          <button aria-label={v.muted ? 'Увімкнути звук' : 'Вимкнути звук'} className="grid size-10 place-items-center rounded-xl border border-zinc-800 bg-transparent text-zinc-200" onClick={() => put({ muted: !v.muted })}>
            {v.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <input type="range" aria-label="Гучність" className="min-w-0 flex-1 accent-violet-500" min={0} max={100} value={Math.round(v.level * 100)}
            onChange={(e) => put({ level: Number(e.target.value) / 100 })} />
        </div>
      ) : <Muted>{error || 'Завантаження…'}</Muted>}
    </Card>
  )
}

function Today() {
  const { value, error } = useLive<Task[]>('/tasks/agenda', 30000)
  return (
    <Card title="Сьогодні">
      {value?.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {value.slice(0, 6).map((t) => (
            <li key={t.id} className={cn('flex gap-3 text-sm', t.done && 'text-zinc-600 line-through')}>
              <span className="w-11 text-zinc-500 tabular-nums">{t.at?.slice(11, 16) ?? '·'}</span>
              <span className="min-w-0 flex-1">{t.title}</span>
            </li>
          ))}
        </ul>
      ) : <Muted>{error || (value ? 'Нічого не заплановано. Напиши зверху «нагадай мені…».' : 'Завантаження…')}</Muted>}
    </Card>
  )
}

function Apps() {
  const { value, error } = useLive<App[]>('/system/apps')
  const [q, setQ] = useState('')
  const [note, setNote] = useState('')
  const found = (value ?? []).filter((a) => a.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8)
  const launch = (a: App) =>
    api(`/system/apps/${encodeURIComponent(a.id)}/launch`, send('POST'))
      .then(() => setNote(`Запускаю: ${a.name}`))
      .catch((e: Error) => setNote(e.message))
  return (
    <Card title="Програми" className="lg:col-span-2">
      <label className="flex items-center gap-2 rounded-xl border border-zinc-800 px-3">
        <Search size={14} className="text-zinc-500" />
        <input aria-label="Пошук програми" className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" placeholder="Пошук програми" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {found.map((a) => (
          <button key={a.id} onClick={() => launch(a)} className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left text-sm text-zinc-200 transition hover:border-violet-500/60">
            <AppWindow size={15} className="shrink-0 text-violet-300" />
            <span className="truncate">{a.name}</span>
          </button>
        ))}
      </div>
      {(note || error || !found.length) && <Muted>{note || error || (value ? 'Нічого не знайдено' : 'Збираю список…')}</Muted>}
    </Card>
  )
}

function Abilities({ caps, ask }: { caps: Caps | null; ask: boolean }) {
  return (
    <Card title="Що вміє агент" className="lg:col-span-3" aside={caps && <span className="text-xs text-zinc-500">{caps.can.length} напрямків</span>}>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {caps?.can.map((a) => (
          <div key={a.id} className="rounded-xl border border-zinc-800 p-3">
            <div className="text-sm font-semibold">{a.title}</div>
            <div className="mt-1 text-xs leading-relaxed text-zinc-500">{a.what}</div>
          </div>
        ))}
        {caps?.cannot.map((a) => (
          <div key={a.id} className="rounded-xl border border-dashed border-zinc-800 p-3 opacity-60">
            <div className="text-sm font-semibold">{a.title}</div>
            <div className="mt-1 text-xs text-zinc-500">Недоступно: {a.why}</div>
          </div>
        ))}
      </div>
      {!caps && <Muted>{ask ? 'Немає зв’язку з ядром.' : 'Завантаження…'}</Muted>}
    </Card>
  )
}

export default function App() {
  const health = useLive<{ model: string }>('/health', 10000)
  const caps = useLive<Caps>('/capabilities')
  const brain = caps.value?.models[0]
  const [chill, setChill] = useState(false)
  const hour = new Date().getHours()
  const hello = hour < 5 ? 'Доброї ночі' : hour < 12 ? 'Доброго ранку' : hour < 18 ? 'Добрий день' : 'Добрий вечір'
  return (
    <div className="relative min-h-screen overflow-hidden">
      <DotPattern className="text-white/10 [mask-image:radial-gradient(520px_circle_at_50%_0,white,transparent)]" />
      <main className="relative mx-auto flex max-w-5xl flex-col gap-5 px-5 py-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="m-0 text-3xl font-semibold tracking-tight">{hello}</h1>
            <p className="m-0 mt-1 text-sm text-zinc-500">{new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span className={cn('size-2 rounded-full', health.error ? 'bg-red-400' : 'bg-emerald-400')} />
            <Cpu size={13} />
            {health.error || (brain ? `${brain.local ? 'локальна' : 'хмарна'}: ${brain.model}` : health.value?.model ?? '…')}
            <button className="ml-2 flex items-center gap-1 rounded-lg border border-zinc-800 bg-transparent px-3 py-1.5 text-zinc-200 hover:border-violet-500/60" onClick={() => setChill(true)}>
              <Flower2 size={13} /> Чіл-зона
            </button>
            <a className="rounded-lg border border-zinc-800 px-3 py-1.5 text-zinc-200 no-underline hover:border-violet-500/60" href="../index.html">Старий вигляд</a>
          </div>
        </header>
        {brain?.waiting_for_key && (
          <p className="m-0 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">
            Для {brain.waiting_for_key} ще немає ключа, тому відповідає {brain.model}. <a className="text-amber-100 underline" href="../index.html">Додати ключ: старий вигляд → Налаштування → Провайдери</a>
          </p>
        )}
        <Ask model={health.value?.model ?? ''} />
        <div className="grid gap-4 lg:grid-cols-3">
          <Pc />
          <Sound />
          <Apps />
          <Today />
          <Abilities caps={caps.value} ask={!!caps.error} />
        </div>
      </main>
      {chill && (
        <div className="fixed inset-0 z-10 flex flex-col bg-[#17121c]" role="dialog" aria-label="Чіл-зона">
          <button aria-label="Закрити чіл-зону" className="absolute top-3 right-3 grid size-9 place-items-center rounded-full border-0 bg-white/10 text-zinc-200" onClick={() => setChill(false)}>
            <X size={16} />
          </button>
          <iframe title="Чіл-зона" src="../chill.html" className="size-full border-0" allow="autoplay" />
        </div>
      )}
    </div>
  )
}
