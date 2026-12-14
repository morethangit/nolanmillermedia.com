// Bug reports and ideas from the app. Stored in Postgres (Neon); the owner gets a push notification through ntfy.
// Nothing here ever receives audio or project files: only what the report form shows the person before they send it.
//
// Environment (set in Vercel): DATABASE_URL, NTFY_TOPIC (a long random topic name the owner subscribes to in the
// ntfy app), FEEDBACK_ADMIN_KEY (lets the owner read reports in the app's inbox).
import { neon } from '@neondatabase/serverless';

const KINDS = ['bug', 'idea', 'other'] as const;
const LIMIT_PER_HOUR = 8;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

let ready: Promise<unknown> | null = null;
function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const sql = neon(url);
  ready ??= (async () => {
    await sql`create table if not exists feedback (
      id bigserial primary key,
      created_at timestamptz not null default now(),
      kind text not null,
      message text not null,
      expected text,
      contact text,
      details jsonb,
      ip_hash text,
      status text not null default 'new'
    )`;
    await sql`create index if not exists feedback_ip on feedback (ip_hash, created_at)`;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return { sql, ready };
}

async function sha(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isAdmin = (req: Request) => {
  const key = process.env.FEEDBACK_ADMIN_KEY;
  return !!key && req.headers.get('x-admin-key') === key;
};

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 40_000) return json({ error: 'Too long.' }, 413);
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return json({ error: 'Not JSON.' }, 400);
  }
  if (str(b.website, 100)) return json({ ok: true }); // a bot filled the hidden field
  const kind = KINDS.includes(b.kind as (typeof KINDS)[number]) ? (b.kind as string) : 'other';
  const message = str(b.message, 5000);
  if (message.length < 3) return json({ error: 'Please say what happened.' }, 400);
  const expected = str(b.expected, 3000) || null;
  const contact = str(b.contact, 200) || null;
  const details = b.details && typeof b.details === 'object' && JSON.stringify(b.details).length < 20_000 ? b.details : null;

  const { sql, ready: r } = db();
  await r;
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim();
  const ipHash = ip ? await sha(`${ip}:${process.env.FEEDBACK_ADMIN_KEY ?? ''}`) : null;
  if (ipHash) {
    const [{ n }] = (await sql`select count(*)::int as n from feedback where ip_hash = ${ipHash} and created_at > now() - interval '1 hour'`) as { n: number }[];
    if (n >= LIMIT_PER_HOUR) return json({ error: 'Lots of reports from here in the last hour. Please try again later.' }, 429);
  }
  const [row] = (await sql`insert into feedback (kind, message, expected, contact, details, ip_hash)
    values (${kind}, ${message}, ${expected}, ${contact}, ${details ? JSON.stringify(details) : null}::jsonb, ${ipHash})
    returning id`) as { id: number }[];

  // Tell the owner. The push carries the report text only, never the reporter's contact details.
  const topic = process.env.NTFY_TOPIC;
  if (topic) {
    const origin = new URL(req.url).origin;
    const label = kind === 'bug' ? 'Bug report' : kind === 'idea' ? 'Idea' : 'Feedback';
    await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: 'POST',
      headers: {
        Title: `CueSketch ${label} #${row!.id}`,
        Tags: kind === 'bug' ? 'bug' : kind === 'idea' ? 'bulb' : 'speech_balloon',
        Priority: kind === 'bug' ? '4' : '3',
        Click: `${origin}/#inbox`,
      },
      body: `${message.slice(0, 600)}${contact ? '\n\n(Left contact details: see the inbox.)' : ''}`,
      signal: AbortSignal.timeout(4000),
    }).catch(() => undefined);
  }
  return json({ ok: true, id: row!.id });
}

/** The owner's inbox: latest reports. */
export async function GET(req: Request) {
  if (!isAdmin(req)) return json({ error: 'Not allowed.' }, 401);
  const { sql, ready: r } = db();
  await r;
  const rows = await sql`select id, created_at, kind, message, expected, contact, details, status from feedback order by created_at desc limit 300`;
  return json({ reports: rows });
}

/** Mark a report done (or new again). */
export async function PATCH(req: Request) {
  if (!isAdmin(req)) return json({ error: 'Not allowed.' }, 401);
  const b = (await req.json().catch(() => ({}))) as { id?: number; status?: string };
  if (!Number.isInteger(b.id) || !['new', 'done'].includes(b.status ?? '')) return json({ error: 'Bad request.' }, 400);
  const { sql, ready: r } = db();
  await r;
  await sql`update feedback set status = ${b.status!} where id = ${b.id!}`;
  return json({ ok: true });
}
