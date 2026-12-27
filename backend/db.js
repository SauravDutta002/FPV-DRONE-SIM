import pg from 'pg';

/* Visit history in Postgres. Everything lives in its own schema, so it can share a database. */
const SCHEMA = `
create schema if not exists kestrel;
create table if not exists kestrel.sessions (id uuid primary key, visitor uuid not null, name text not null, device text not null, place text, started_at timestamptz not null default now(), last_seen timestamptz not null default now(), flown int not null default 0);
create index if not exists sessions_started on kestrel.sessions (started_at desc);
create index if not exists sessions_visitor on kestrel.sessions (visitor);
create table if not exists kestrel.visits (session uuid not null references kestrel.sessions on delete cascade, place text not null, day date not null default current_date, flown int not null default 0, primary key (session, place, day));
create table if not exists kestrel.rooms (id uuid primary key, code text not null, host text not null, place text not null, opened_at timestamptz not null default now(), closed_at timestamptz, peak int not null default 1, pilots text[] not null default '{}');
create index if not exists rooms_opened on kestrel.rooms (opened_at desc);
create table if not exists kestrel.accounts (sub text primary key, name text not null, saved jsonb, created_at timestamptz not null default now(), last_in timestamptz not null default now());
create table if not exists kestrel.logins (key text primary key, sub text not null references kestrel.accounts on delete cascade, until timestamptz not null);
create table if not exists kestrel.admin_sessions (key text primary key, who text not null, until timestamptz not null);
create table if not exists kestrel.feedback (id uuid primary key, kind text not null, body text not null, name text not null, place text, device text not null, at timestamptz not null default now());
create index if not exists feedback_at on kestrel.feedback (at desc);`;

export async function openDb(url) {
  const pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 20000, connectionTimeoutMillis: 15000 });
  pool.on('error', () => {});            // an idle connection dropped by the host: the pool opens another
  await pool.query(SCHEMA);
  // Rooms still marked open belong to a server that has since restarted
  await pool.query("update kestrel.rooms set closed_at = now() where closed_at is null and opened_at < now() - interval '1 minute'");
  const rows = async (q, a) => (await pool.query(q, a)).rows;
  await pool.query('delete from kestrel.logins where until < now()');
  return {
    /** Pilots who signed in. Only a digest of each session is stored, so the table alone cannot sign anyone in. */
    accounts: {
      async signIn(sub, name, key, until) { const [a] = await rows('insert into kestrel.accounts (sub, name) values ($1,$2) on conflict (sub) do update set last_in = now() returning sub, name, saved', [sub, name]); await pool.query('insert into kestrel.logins (key, sub, until) values ($1,$2,$3)', [key, sub, new Date(until)]); return a; },
      async who(key) { return (await rows('select a.sub, a.name, a.saved from kestrel.logins l join kestrel.accounts a using (sub) where l.key = $1 and l.until > now()', [key]))[0] || null; },
      async keep(sub, name, saved) { await pool.query('update kestrel.accounts set name = $2, saved = $3 where sub = $1', [sub, name, JSON.stringify(saved)]); },
      async signOut(key) { await pool.query('delete from kestrel.logins where key = $1', [key]); },
      async forget(sub) { await pool.query('delete from kestrel.accounts where sub = $1', [sub]); },
    },
    /** The admin's sessions, so a restart does not cut the 12 hours short. Digests only: of the cookie, and of the address it was for. */
    admins: {
      async add(key, who, until) { await pool.query('delete from kestrel.admin_sessions where until < now()'); await pool.query('insert into kestrel.admin_sessions (key, who, until) values ($1,$2,$3)', [key, who, new Date(until)]); },
      async find(key) { const [s] = await rows('select who, until from kestrel.admin_sessions where key = $1 and until > now()', [key]); return s ? { who: s.who, until: s.until.getTime() } : null; },
      async remove(key) { await pool.query('delete from kestrel.admin_sessions where key = $1', [key]); },
    },
    /** What players wrote. */
    feedback: {
      async add(f) { await pool.query('insert into kestrel.feedback (id, kind, body, name, place, device) values ($1,$2,$3,$4,$5,$6)', [f.id, f.kind, f.text, f.name, f.place, f.device]); },
      async list() { return rows('select id, kind, body as text, name, place, device, at from kestrel.feedback order by at desc limit 200'); },
      async remove(id) { await pool.query('delete from kestrel.feedback where id = $1', [id]); },
    },
    async save(sessions, rooms) {
      const c = await pool.connect();
      try {
        await c.query('begin');
        for (const s of sessions) {
          await c.query('insert into kestrel.sessions (id, visitor, name, device, place, started_at, flown) values ($1,$2,$3,$4,$5,$6,$7) on conflict (id) do update set name = $3, place = $5, last_seen = now(), flown = kestrel.sessions.flown + $7', [s.id, s.visitor, s.name, s.device, s.place, new Date(s.since), Math.round(s.flown)]);
          for (const [place, sec] of s.places) await c.query('insert into kestrel.visits (session, place, flown) values ($1,$2,$3) on conflict (session, place, day) do update set flown = kestrel.visits.flown + $3', [s.id, place, Math.round(sec)]);
        }
        for (const r of rooms) await c.query('insert into kestrel.rooms (id, code, host, place, opened_at, closed_at, peak, pilots) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (id) do update set host = $3, place = $4, closed_at = $6, peak = $7, pilots = $8', [r.uid, r.code, r.host, r.place, new Date(r.opened), r.closed ? new Date(r.closed) : null, r.peak, r.names]);
        await c.query('commit');
      } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
    },
    async history(days) {
      const [totals, places, daily, sessions, rooms] = await Promise.all([
        rows("select count(distinct visitor)::int visitors, count(*)::int sessions, coalesce(sum(flown),0)::int flown, count(distinct visitor) filter (where started_at > now() - interval '24 hours')::int today from kestrel.sessions where started_at > now() - make_interval(days => $1)", [days]),
        rows('select v.place, count(distinct s.visitor)::int visitors, count(distinct v.session)::int sessions, sum(v.flown)::int flown from kestrel.visits v join kestrel.sessions s on s.id = v.session where v.day > current_date - $1::int group by 1 order by 2 desc, 4 desc', [days]),
        rows("select to_char(d, 'YYYY-MM-DD') as day, count(distinct s.visitor)::int visitors from generate_series(current_date - ($1::int - 1), current_date, '1 day') d left join kestrel.sessions s on s.started_at::date = d::date group by d order by d", [days]),
        rows('select name, device, place, started_at, last_seen, flown from kestrel.sessions order by started_at desc limit 60'),
        rows('select code, host, place, opened_at, closed_at, peak, pilots from kestrel.rooms order by opened_at desc limit 40'),
      ]);
      return { totals: totals[0], places, daily, sessions, rooms };
    },
    close: () => pool.end(),
  };
}
