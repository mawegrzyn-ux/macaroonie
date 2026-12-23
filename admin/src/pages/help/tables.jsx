// src/pages/help/tables.jsx
// The Help page's "Tables" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'tables'
export const label = 'Tables'
export const order = 70

// ── TABLES ──────────────────────────────────────
export function Section() {
  return (
    <section id="tables" data-help="">
      <H2>Tables</H2>
      <P>
        <strong>Tables</strong> holds one venue&apos;s tables, the tables that join for a bigger party, the
        ones that never do, and the sections. Pick the venue in the bar at the top. The line under the
        page&apos;s name says how many tables there are and how many guests they seat.
      </P>

      <H3>Adding tables</H3>
      <P>
        Press <strong>Add a table</strong> and give it a name (T1, Bar 3, Window), how many guests it seats,
        from and to, and its section. The pencil on a table&apos;s row changes them.
      </P>
      <P>
        The bin takes a table out of use, after asking: nobody can be booked on it any more, and bookings
        already on it stay. To put it back, tap its pencil and tick <strong>In use</strong>.
      </P>

      <H3>Setting table order</H3>
      <P>
        Drag a table by the dots at the start of its row, to the order they stand in. It is saved as you let
        go. The Timeline shows the tables in this order, and tables that follow each other here count as next
        to each other when a big party needs several.
      </P>
      <InfoBox type="tip">
        Follow the floor: tables that stand side by side should be side by side in the list.
      </InfoBox>

      <H3>Tables that join</H3>
      <P>
        <strong>Tables that join</strong> are the ones you push together for a party bigger than one table.
        Press <strong>Add</strong>, tap the tables (two or more), and check how many guests they seat
        together. The name is filled in from the tables if you leave it empty.
      </P>
      <P>
        Guests booking online are given one table when one fits, and joined tables when the party needs them.
        A yellow note says when a join is there for staff only, for example because its tables are in
        different sections: Booking rules, Joining tables, changes that.
      </P>

      <H3>Tables that never join</H3>
      <P>
        <strong>Never join</strong> is for two tables with a pillar or a door between them. Press{' '}
        <strong>Add</strong>, tap the two tables, then <strong>Never join these</strong>. Macaroonie never
        joins them for a booking by itself. The bin lets them join again. Staff can still put one booking on
        both.
      </P>

      <H3>Sections</H3>
      <P>
        A section is a part of the room, such as Main floor or Terrace. Type its name under{' '}
        <strong>Sections</strong> and press <strong>Add</strong>, then choose it on each table. The Timeline
        shows the tables under their section&apos;s name.
      </P>

      <H3>Joined tables on the Timeline</H3>
      <P>
        A booking on joined tables is one tall tile across their rows when the tables follow each other in
        the list, and a tile for each group of neighbours when they don&apos;t.
      </P>
    </section>
  )
}
