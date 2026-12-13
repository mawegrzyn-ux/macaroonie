// src/pages/docs/services.jsx
// The Docs page's "Services & Jobs" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, Code } from './parts.jsx'

export const id = 'services'
export const label = 'Services & Jobs'
export const order = 450

// ── SERVICES ────────────────────────────────────
export function Section() {
  return (
    <section id="services" data-doc="">
      <H2>Services &amp; Jobs</H2>
      <div className="space-y-4">
        {[
          {
            name: 'broadcastSvc.js',
            path: 'src/services/broadcastSvc.js',
            desc: 'Sends a WebSocket message to all admin clients subscribed to the venue. Call after every booking mutation.',
            code: "broadcastBooking('booking.created', booking)\nbroadcastBooking('booking.updated', booking)",
          },
          {
            name: 'WebSocket server',
            path: 'src/config/ws.js',
            desc: 'Runs on the same HTTP server (attachWss(httpServer) from server.js). The staff socket, /ws?token=<sign-in token>&venue=<venue id> (the Timeline and the phone\'s booking pages, useRealtimeBookings), hears every booking with the guest\'s name, email, phone and notes, so each check closes it when it fails (13 Dec 2026): the token through middleware/auth.js\'s verifyAccessToken() (signature, expiry, audience, issuer; 4001 Invalid token), the venue in an active group, then a platform admin by sub, else an active users row in the venue\'s group found by sub (never by email) whose role has Bookings at View or above (levelsForUser() and permissionAtLeast(); 4003 Forbidden); a database failure closes 1011 Try again, and a socket the client closed while the checks ran never joins. It closes itself with 4001 Token expired at the token\'s exp (a timer capped at 24 days, below setTimeout\'s limit, cleared on close); the admin reconnects 3 s after any close with a fresh token (auth0-spa-js treats a token as expired 60 s early), so the checks run again. Until 13 Dec 2026 server.js checked these tokens with @fastify/jwt\'s placeholder HS256 secret, which refused every Auth0 token: staff never got live updates. Devices sign in otherwise: ?pos_device=&secret= for a till (room pos:<venueId>), ?screen=&secret= for a menu screen, ?kitchen_live= and ?board_live= links, ?remote_agent= and ?remote_view=. Rooms keyed by venue_id. The API runs as several PM2 processes and a socket belongs to one of them, so broadcast() delivers locally and publishes on Redis (channel macaroonie:ws); the other processes relay it to their sockets (each message carries its origin, so none is delivered twice). With Redis down only the sending process\'s clients hear it; the pages also poll.',
            code: "// The admin connects (useRealtimeBookings):\nnew WebSocket(`wss://<host>/ws?venue=${venueId}&token=${accessToken}`)\n// Server, once the checks pass:\n{ type: 'connected', venueId }\n\n// Server pushes after mutations:\n{ type: 'booking.created' | 'booking.updated', booking: { ... } }\n\n// Closes: 4001 Invalid token | Token expired, 4003 Forbidden, 1011 Try again",
          },
          {
            name: 'BullMQ queues',
            path: 'src/jobs/<queue-name>.js',
            desc: 'Redis-backed queues, one file per job named after its queue, each exporting name, label (its row on Platform status), every (ms, or null), order (its place on the status), queue and start(log, { app }) (starts its worker and repeat). loadJobs() in jobs/queues.js reads the folder (files without a name and start(), such as connection.js and emailWorker.js, are helpers); server.js starts every worker in every API process and watches it, and JOBS in services/platformStatus.js is built from the same list. jobs/connection.js holds the Redis connection and the key prefix (QUEUE_PREFIX, default bull) every queue and worker shares; queues.js also re-exports the ten queues under their old names (notificationQueue, holdSweepQueue, ...). The jobs: notifications (booking and order emails), hold-sweep (every minute: expired holds, online orders past their time, due menu releases), review-scrape (Apify reviews), website-publish (scheduled publishes), gloriafood-poll (every minute), ai-cleanup (hourly: Pepper chat retention and audit clean-up, ai/erase.js cleanUpAi(), and the other clean-ups), local-info, report-schedules, cash-autofill, task-notices. A job file never imports jobs/queues.js (or anything that does): the status reads the jobs with a top-level await, and a file that led back would never finish loading. Repeat jobs are added at start-up and need Redis; BullMQ keeps one repeat per name however many processes add it.',
            code: null,
          },
          {
            name: 'occupancySvc.js',
            path: 'src/services/occupancySvc.js',
            desc: 'Table occupancy and the moves engine (MV1, 11 Dec 2026). tableIsFree(), combinationIsFree() and assertAllocationFree() wrap migration 070\'s table_is_free() / combination_is_free() (lock: true takes each table\'s advisory lock); allocateBestFit() picks a free table, else a free combination, else (allowDisplace) moves others. The moves engine frees one whole active combination at the venue for a new party at the same time: canWidgetDisplace() is the dry run behind the widget\'s slots and the staff slots\' moves marker, tryWidgetDisplace() and tryDisplaceCombo() carry it out (the widget\'s /book and hold, the phone\'s move_others hold). It never plans a combination where a member table has, in the window, a party that is in (arrived, seated), a locked booking, another venue\'s booking or a live hold, on the table or through a combination containing it (cannotMoveOn(), shared by the dry run and the plan). Each booking in the way goes to the smallest free table, else a free combination that does not touch the freed one; if one cannot go, nothing is planned. What is carried out is exactly the plan. As every booking writer does, it takes the table locks before it touches a booking row: the freed combination\'s tables (waiting), then the landing places\' without waiting on one another writer holds (tried again for a second, then refused), so it never deadlocks with a hold, a confirm, a staff move or another move. Each move is an UPDATE that applies only while the booking is where it was planned, the same size, movable and in the way; then the freed combination and every landing place are checked free again. Any failure throws 409 with code moves_changed and the caller\'s transaction rolls back, moves and hold; the widget\'s routes (and so Pepper\'s guest hold) give their own no-tables words with the same code. Every caller makes a new booking, so the engine has no booking exclusion.',
            code: "const plan = await canWidgetDisplace(tx, venueId, covers, startsAt, windowEnd)\n// { combinationId, tableId } or null; nothing written\n\nconst done = await tryDisplaceCombo(tx, venueId, combinationId, startsAt, windowEnd)\n// null: no plan, nothing written\n// { tableId, combinationId, displacedIds, displaced }\n// throws 409 { error, code: 'moves_changed' } when a booking or place changed",
          },
          {
            name: 'DB helpers',
            path: 'src/config/db.js',
            desc: 'Core database abstraction. Handle carefully.',
            code: "// withTenant — transaction with RLS context\nawait withTenant(tenantId, async tx => {\n  const [row] = await tx`SELECT * FROM bookings WHERE id = ${id} AND tenant_id = ${tenantId}`\n  return row\n})\n\n// withSystem — system mode (migration 176), only to find the tenant first\nawait withSystem(async tx => {\n  const [t] = await tx`SELECT tenant_id FROM tenant_site WHERE subdomain_slug = ${slug}`\n  return t\n})",
          },
        ].map(item => (
          <div key={item.name} className="border rounded-lg p-4">
            <div className="flex flex-wrap items-baseline gap-2 mb-1">
              <span className="font-semibold text-sm">{item.name}</span>
              <code className="text-xs text-muted-foreground">{item.path}</code>
            </div>
            <p className="text-sm text-muted-foreground mb-3">{item.desc}</p>
            {item.code && <Code>{item.code}</Code>}
          </div>
        ))}
      </div>
    </section>
  )
}
