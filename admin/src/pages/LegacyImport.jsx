// src/pages/LegacyImport.jsx
//
// Import old records (/legacy-import, module test_data): one spreadsheet of
// the old checklists and food safety logs, into the venue in the bar above.
// Three steps: choose the file, check it (the same run as the import, undone
// at the end: nothing is written), then add what it found, asked once more
// with the venue and the count. The answer on screen always belongs to this
// venue and this file. POST /api/legacy-import (services/legacyImportSvc.js,
// shared with scripts/import-legacy-checklists.js); the words are
// components/foodSafety/oldRecordsWords.js.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheet } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { usePageVenue } from '@/components/layout/venue'
import { importSentence, missingWords, newEquipment, newTimes, recordsIn, sheetName, sheetWords } from '@/components/foodSafety/oldRecordsWords'
import { Ask, Btn, Chip, EmptyPage, ErrorNote, Note, PageHeader, Section, ViewOnly, btnCls } from '@/components/kit'

const records = n => n.toLocaleString('en-GB') + (n === 1 ? ' record' : ' records')

function LegacyImport() {
  const api = useApi()
  const qc = useQueryClient()
  // Even the check runs through the import route, which needs Manage on Test data.
  const perm = usePermission('test_data')
  const { data: venues = [], isSuccess } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues)
  const venue = venues.find(v => v.id === venueId)
  const [file, setFile] = useState(null)
  const [asking, setAsking] = useState(null)   // the venue asked about

  const run = useMutation({
    mutationFn: v => api.upload('/legacy-import', v.file, { venue_id: v.venueId, commit: v.commit }),
    onSuccess: (r, v) => {
      setAnswer({ venueId: v.venueId, file: v.file, report: r.report, done: !!r.committed })
      if (v.commit) qc.invalidateQueries()
    },
    onSettled: () => setAsking(null),
  })
  // An answer about another venue, or another file, is not this one's. The last one stays while the
  // records are being added, and after adding them failed: it says what is being added.
  const [answer, setAnswer] = useState(null)   // { venueId, file, report, done }
  const mine = run.variables?.venueId === venueId && run.variables?.file === file
  const said = answer?.venueId === venueId && answer.file === file ? answer : null
  const report = said?.report ?? null
  const done = !!said?.done
  const n = recordsIn(report)
  const equipment = newEquipment(report), times = newTimes(report)
  const adds = n > 0 || equipment.length > 0 || times.length > 0
  const what = n ? records(n) : 'the fridges, freezers and check times'
  const start = commit => run.mutate({ file, venueId, commit })

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Import old records" says={venue ? importSentence({ venue: venue.name, file, report, done, adding: mine && run.isPending && !!run.variables.commit }) : ' '}><ViewOnly perm={perm} /></PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          {isSuccess && !venues.length && <EmptyPage icon={FileSpreadsheet} title="Add a venue first" text="Old records are brought in to a venue." />}
          {venue && (
            <>
              <Note testid="import-warning">
                <span className="flex items-start gap-3"><FileSpreadsheet className="w-5 h-5 shrink-0 mt-0.5" />
                  <span><strong>This is done once for a venue, and can&apos;t be taken back here.</strong> The records join {venue.name}&apos;s own checklists and food safety logs. Nothing already there is changed, so the same spreadsheet twice does no harm.</span></span>
              </Note>
              <Section title="1. The spreadsheet" hint="An Excel file (.xlsx) with the old sheets in it. Make the venue's checklists on Checklists first: the old ones are matched to them by their tasks.">
                <div className="flex flex-wrap items-center gap-3">
                  <span className={cn(btnCls(file ? 'plain' : 'main'), 'relative', perm.canManage && !run.isPending ? 'cursor-pointer' : 'opacity-50')}>
                    {file ? 'Choose another file' : 'Choose the file'}
                    <input type="file" accept=".xlsx" aria-label="Choose the spreadsheet" disabled={!perm.canManage || run.isPending} data-testid="import-file"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
                      onChange={e => { const f = e.target.files?.[0]; if (f) { setFile(f); setAsking(null); run.reset() } e.target.value = '' }} />
                  </span>
                  {file && <span className="text-base break-all">{file.name}</span>}
                </div>
              </Section>
              {file && (
                <Section title="2. Check it" hint={'Reads the spreadsheet against ' + venue.name + ' and says what would be added. Nothing is added.'}>
                  <Btn kind={report ? 'plain' : 'main'} busy={run.isPending && !run.variables?.commit} disabled={!perm.canManage || run.isPending} onClick={() => start(false)} data-testid="import-check">Check the spreadsheet</Btn>
                  {mine && !run.variables?.commit && <ErrorNote error={run.error} />}
                </Section>
              )}
              {report && (
                <Section title={done ? 'What was added' : '3. Add them to ' + venue.name} testid="import-report">
                  {done && <Note tone="done" testid="import-done">{n ? records(n) + ' added to ' + venue.name + '.' : 'Nothing was added.'} You can find them on Checklists and Food safety, on their own days.</Note>}
                  <div className="divide-y border-y empty:hidden">
                    {Object.entries(report).filter(([, s]) => !s.missingSheet).map(([sheet, s]) => {
                      const w = sheetWords(s, done)
                      return (
                        <div key={sheet} className="py-3">
                          <p className="text-base font-semibold flex flex-wrap items-center gap-2">{sheetName(sheet)} {w.skipped && <Chip tone={s.noConfidentTemplate ? 'due' : 'plain'}>{done ? 'Left out' : 'Nothing to add'}</Chip>}</p>
                          {w.lines.map(l => <p key={l} className="text-sm text-muted-foreground break-words">{l}</p>)}
                        </div>
                      )
                    })}
                  </div>
                  {missingWords(report) && <p className="text-sm text-muted-foreground">{missingWords(report)}</p>}
                  {(equipment.length > 0 || times.length > 0) && (
                    <p className="text-sm">{done ? 'It also set up ' : 'It would also set up '}{[equipment.length && 'the fridges and freezers ' + equipment.join(', '), times.length && 'the check times ' + times.join(', ')].filter(Boolean).join(', and ')} for {venue.name}.</p>
                  )}
                  {!done && adds && (asking === venueId ? (
                    <Ask danger={false} title={'Add ' + what + ' to ' + venue.name + '?'} text="They join the venue's own records, and there is no button that takes them out again."
                      yes="Yes, add them" busy={run.isPending} onYes={() => start(true)} onNo={() => setAsking(null)} testid="import-ask" />
                  ) : <Btn kind="main" disabled={!perm.canManage || run.isPending} onClick={() => setAsking(venueId)} data-testid="import-add">Add {what}</Btn>)}
                  {mine && run.variables?.commit && <ErrorNote error={run.error} />}
                </Section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default inRole('test_data', 'Import old records', LegacyImport)
