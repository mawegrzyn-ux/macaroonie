// src/components/platform/PlatformStatusCard.jsx
//
// Platform page, Services tab (22 Nov 2026, OUTSTANDING 45): whether the
// platform is up. One answer (up, degraded, down) with the reasons, then the
// database, Redis, the machine, the API processes (their heartbeats) and the
// background jobs (when each last ran, late ones marked, queue counts, the
// last error). GET /api/platform/status (services/platformStatus.js), read
// again every 30 seconds while the tab is open.
import { useQuery } from '@tanstack/react-query'
import { formatDistanceToNowStrict, parseISO } from 'date-fns'
import { RefreshCw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, ErrorNote, Note, Section } from '@/components/kit'
import { Spinner } from './parts'
import { everyWords, STATE_WORDS } from './platformWords'

const ago = iso => (iso ? formatDistanceToNowStrict(parseISO(iso), { addSuffix: true }) : 'Not since the last restart')
const ALERT_WORDS = { down: 'down', degraded: 'running slow', up: 'back up' }

function Service({ name, ok, says, children, testid }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3" data-testid={testid}>
      <span className="w-28 shrink-0 text-sm font-semibold">{name}</span>
      {says && <Chip tone={ok ? 'done' : 'late'}>{says}</Chip>}
      <span className="flex-1 min-w-[14rem] text-sm text-muted-foreground break-words">{children}</span>
    </div>
  )
}
const Head = ({ names }) => <thead><tr className="text-left">{names.map(n => <th key={n} className="py-2 pr-4 text-sm font-semibold whitespace-nowrap">{n}</th>)}</tr></thead>

export default function PlatformStatusCard() {
  const api = useApi()
  const { data: s, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ['platform-status'], queryFn: () => api.get('/platform/status'), refetchInterval: 30_000,
  })
  const state = STATE_WORDS[s?.state] || STATE_WORDS.degraded
  const m = s?.machine
  return (
    <Section title="How the platform is running" testid="platform-status" bodyClass="p-4 space-y-6"
      actions={<Btn onClick={() => refetch()} disabled={isFetching}><RefreshCw className={cn('w-4 h-4', isFetching && 'animate-spin')} /> Check now</Btn>}>
      {isLoading && <Spinner />}
      {error && <ErrorNote error={(s ? 'These figures are from before: the last check got no answer. ' : 'The API gave no answer. ') + error.message} />}
      {s && (<>
        <div data-testid="platform-state" data-state={s.state}>
          <Note tone={state.tone}>
            <p className="text-base font-bold">{state.label}</p>
            {s.reasons?.length > 0 && <ul className="mt-1 list-disc pl-5">{s.reasons.map(r => <li key={r}>{r}</li>)}</ul>}
            <p className="mt-1">
              Checked {ago(s.checked_at)}.{s.deployed?.commit && ' Version ' + s.deployed.commit + (s.deployed.branch ? ' from ' + s.deployed.branch : '') + '.'}{s.node_env && ' Running as ' + s.node_env + '.'}
            </p>
          </Note>
          <p className="mt-2 text-sm text-muted-foreground" data-testid="platform-alerts">
            Platform admins are emailed when it is down for 2 minutes or slow for 30, and again when it is back.
            {s.alert ? ' Last: ' + (ALERT_WORDS[s.alert.kind] || s.alert.kind) + ' ' + ago(s.alert.at) + (s.alert.of ? ', to ' + s.alert.to + ' of ' + s.alert.of : '') + '.' : ' None sent yet.'}
          </p>
        </div>

        <div className="divide-y border-y">
          <Service name="Database" ok={s.database.ok} says={s.database.ok ? 'Answering' : 'Not answering'}>
            {s.database.ok ? `${s.database.ms} ms, ${s.database.size_mb} MB, ${s.database.connections} connections, Postgres ${String(s.database.version || '').split(' ')[0]}` : s.database.error}
          </Service>
          <Service name="Redis" ok={s.redis.ok} says={s.redis.ok ? 'Answering' : 'Not answering'}>
            {s.redis.ok ? `${s.redis.ms} ms, ${s.redis.used_memory} used` : s.redis.error}
          </Service>
          <Service name="Machine" testid="platform-machine" ok={false} says={m.disk && m.disk.free_pct < 10 ? 'Disk nearly full' : null}>
            {m.host}. {m.disk ? `Disk ${m.disk.free_gb} of ${m.disk.total_gb} GB free (${m.disk.free_pct}%)` : 'Disk not known'}, memory {m.memory.free_gb} of {m.memory.total_gb} GB free,
            {' '}load {m.load.join(' ')} on {m.cpus} CPUs, running for {m.uptime_h} hours.
          </Service>
        </div>

        <div>
          <h3 className="text-base font-bold">API processes</h3>
          {s.processes.length === 0
            ? <p className="text-sm text-muted-foreground">None has said it is running{s.redis.ok ? '' : ' (Redis is down, so they can\'t be read)'}.</p>
            : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="platform-processes">
                  <Head names={['Process', 'Running since', 'Last heard from', 'Memory']} />
                  <tbody className="divide-y">
                    {s.processes.map(p => (
                      <tr key={p.host + p.pid}>
                        <td className="py-2 pr-4">{p.host}{p.instance != null ? ', number ' + p.instance : ''}, pid {p.pid}</td>
                        <td className="py-2 pr-4">{ago(p.started_at)}</td>
                        <td className="py-2 pr-4">{ago(p.beat_at)}</td>
                        <td className="py-2 tabular-nums">{p.rss_mb} MB</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </div>

        <div>
          <h3 className="text-base font-bold">Background jobs</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="platform-jobs">
              <Head names={['Job', 'Runs', 'Last ran', 'Waiting', 'Failed']} />
              <tbody className="divide-y">
                {s.jobs.map(j => (
                  <tr key={j.name} data-testid="platform-job" data-late={j.late ? '1' : '0'} className="align-top">
                    <td className="py-2 pr-4">
                      <span className="font-medium">{j.label}</span>{j.late && <Chip tone="due" className="ml-2">Late</Chip>}
                      {j.last_error && <p className="text-sm text-red-800 break-words">Last failed {ago(j.last_failed_at)}: {j.last_error}</p>}
                    </td>
                    <td className="py-2 pr-4 text-muted-foreground">{everyWords(j.every_s)}</td>
                    <td className="py-2 pr-4">{j.every_s == null && !j.last_done_at ? 'Not yet' : ago(j.last_done_at)}</td>
                    <td className="py-2 pr-4 tabular-nums">{j.counts ? j.counts.waiting + j.counts.delayed : ''}</td>
                    <td className={cn('py-2 tabular-nums', j.counts?.failed ? 'text-red-800 font-semibold' : '')}>{j.counts ? j.counts.failed : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">Failed counts the runs kept after failing (each queue keeps its last few). A job is late after missing three of its times.</p>
        </div>
      </>)}
    </Section>
  )
}
