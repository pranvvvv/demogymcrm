/** Stand-ins for Google, Supabase and Resend, so tests run offline and touch no real account. */
import { createHash } from 'node:crypto';

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const colIndex = (c) => c.charCodeAt(0) - 65;

export function fakeServices() {
  const f = {
    profiles: new Map(), google_connections: new Map(), subscriptions: new Map(), users: new Map(),
    sheets: new Map(), emails: [], pushes: [], whatsapp: [], calls: [], rpc: [], adminLog: [], orders: new Map(), checkouts: [], stripe: [], stripeSays: {}, gc: [], gcSays: {}, dodo: new Map(), payments: [], offer: { active: true, spots: 30, months: 3, taken: 28 }, authRequests: new Map(),
    nextUser: { sub: 'g1', email: 'owner@example.com', name: 'Asha Rao' },
    scope: 'openid email profile https://www.googleapis.com/auth/drive.file',
    grantRefresh: true, revoked: new Set(), emailDown: false, maxParallelWrites: 0,
  };
  let parallel = 0;

  /** What a person does on Google's page: read the URL we send them to and come back with a code. */
  f.approve = (location) => {
    const u = new URL(location);
    const code = 'code-' + Math.random();
    f.authRequests.set(code, { q: u.searchParams, user: { ...f.nextUser } });
    return u.searchParams.get('redirect_uri') + '?code=' + encodeURIComponent(code) + '&state=' + encodeURIComponent(u.searchParams.get('state'));
  };

  const rest = async (req, url) => {
    if (req.headers.get('apikey') !== 'sb_secret_test') return json({ message: 'no key' }, 401);
    const table = url.pathname.split('/').pop();
    if (url.pathname.includes('/rpc/')) {
      const a = await req.json();
      f.rpc.push([table, a]);
      if (table === 'admin_data') return json({ users: [...f.profiles.values()].map((p) => ({ id: p.id, email: p.email, name: p.name, gym: p.gym_name, whatsapp: p.whatsapp, kind: p.kind, pending: p.pending_edit, note: p.admin_note, ...f.subscriptions.get(p.id) })), payments: [], usage: [], log: f.adminLog, errors: [], errorsDay: 0 });
      if (table === 'due_reports') {
        const here = (g) => new Intl.DateTimeFormat('sv-SE', { timeZone: g.zone, dateStyle: 'short', timeStyle: 'medium' }).format(new Date(a.p_now));
        return json([...f.google_connections.values()].filter((g) => { const h = Number(here(g).slice(11, 13)); return g.spreadsheet_id && g.refresh_token_enc && h >= g.report_hour && h <= g.report_hour + 2 &&
          (!g.last_report_date || g.last_report_date < here(g).slice(0, 10)); }).map((g) => ({ user_id: g.user_id, day: here(g).slice(0, 10) })));
      }
      if (table === 'undo_payment') return json(false);
      return table === 'add_payment' ? json('2027-01-26T00:00:00+00:00') : new Response(null, { status: 204 });
    }
    if (table === 'admin_log') { if (req.method === 'POST') f.adminLog.push(await req.json()); return new Response(null, { status: 201 }); }
    if (table === 'launch_offer') {
      if (req.method === 'PATCH') { Object.assign(f.offer, await req.json()); return new Response(null, { status: 204 }); }
      return f.offer ? json([f.offer]) : json({ message: 'no table' }, 404);
    }
    if (table === 'payments') return new Response(null, { status: 204 });
    const pk = table === 'profiles' ? 'id' : 'user_id';
    if (req.method === 'POST') {
      const row = await req.json();
      if (!f[table].has(row[pk])) {
        const base = { subscriptions: { trial_ends_at: new Date(Date.now() + 7 * 864e5).toISOString(), plan: null, paid_until: null, trial_mail: null },
          google_connections: { refresh_token_enc: null, spreadsheet_id: null, report_hour: 7, last_report_date: null, zone: 'Asia/Kolkata' },
          profiles: { gym_name: '', whatsapp: '', kind: 'gym', country: '' } }[table];
        f[table].set(row[pk], { ...base, ...row });
      }
      return new Response(null, { status: 201 });
    }
    if (req.method === 'PATCH') {
      Object.assign(f[table].get(url.searchParams.get(pk).slice(3)), await req.json());
      return new Response(null, { status: 204 });
    }
    if (table === 'profiles') {
      const id = url.searchParams.get('id').slice(3);
      const p = f.profiles.get(id);
      return json(p ? [{ ...p, google_connections: f.google_connections.get(id), subscriptions: f.subscriptions.get(id) }] : []);
    }
    if (table === 'subscriptions') {
      const [gt, lte] = ['gt', 'lte'].map((k) => Date.parse(url.searchParams.getAll('trial_ends_at').find((v) => v.startsWith(k + '.')).slice(k.length + 1)));
      const told = url.searchParams.get('trial_mail') === 'is.null' ? [null] : [null, 'soon'];
      return json([...f.subscriptions.values()].filter((s) => !s.paid_until && Date.parse(s.trial_ends_at) > gt && Date.parse(s.trial_ends_at) <= lte && told.includes(s.trial_mail))
        .map((s) => ({ user_id: s.user_id, trial_ends_at: s.trial_ends_at, profiles: { ...f.profiles.get(s.user_id), google_connections: f.google_connections.get(s.user_id) } })));
    }
    return json({ message: 'no such call' }, 404);
  };

  const cellOf = (c) => { const v = c && c.userEnteredValue; return v ? v.numberValue ?? v.stringValue : ''; };
  const sheets = async (req, url) => {
    const tok = (req.headers.get('authorization') || '').slice(7);
    if (!tok.startsWith('at-')) return json({ error: {} }, 401);
    const path = decodeURIComponent(url.pathname.replace('/v4/spreadsheets', ''));
    if (path === '') {
      const doc = await req.json();
      const id = 'sheet_' + String(f.sheets.size + 1).padStart(20, '0');
      f.sheets.set(id, { owner: tok, doc, title: doc.properties.title, tabs: Object.fromEntries(doc.sheets.map((s) => [s.properties.title, {
        id: s.properties.sheetId, rows: s.data[0].rowData.map((r) => (r.values || []).map(cellOf)).filter((r) => r.some((v) => v !== '')) }])) });
      return json({ spreadsheetId: id });
    }
    const [, id, rest_] = path.match(/^\/([\w-]+)(.*)$/);
    const s = f.sheets.get(id);
    if (!s || s.owner !== tok) return json({ error: { message: 'Requested entity was not found.' } }, 404);
    const range = (r) => { const m = r.match(/^(\w+)!([A-Z])(\d+):([A-Z])(\d*)$/); return { tab: s.tabs[m[1]], c1: colIndex(m[2]), r1: +m[3], c2: colIndex(m[4]), r2: m[5] ? +m[5] : Infinity }; };
    if (req.method === 'GET' && rest_ === '') return json({ properties: { title: s.title }, sheets: Object.entries(s.tabs).map(([title, t]) => ({ properties: { title, sheetId: t.id, gridProperties: { rowCount: Math.max(1000, t.rows.length) } } })) });
    if (rest_.startsWith('/values:batchGet')) return json({ valueRanges: url.searchParams.getAll('ranges').map((r) => {
      const { tab, c1, r1, c2, r2 } = range(r);
      return { values: tab.rows.slice(r1 - 1, r2).map((row) => row.slice(c1, c2 + 1)) }; }) });
    f.maxParallelWrites = Math.max(f.maxParallelWrites, ++parallel);
    await new Promise((r) => setTimeout(r, 5));
    parallel--;
    const body = await req.json();
    if (rest_.includes(':append')) { range(rest_.slice(8, -7)).tab.rows.push(body.values[0]); return json({}); }
    if (rest_ === ':batchUpdate') {
      if (f.batchDown) return json({ error: { status: 'INTERNAL' } }, 500);
      const byId = (n) => Object.values(s.tabs).find((t) => t.id === n);
      for (const q of body.requests) {
        if (q.deleteDimension) {
          const d = q.deleteDimension.range;
          byId(d.sheetId).rows.splice(d.startIndex, d.endIndex - d.startIndex);
        } else if (q.insertDimension) {
          const d = q.insertDimension.range;
          byId(d.sheetId).rows.splice(d.startIndex, 0, ...Array.from({ length: d.endIndex - d.startIndex }, () => []));
        } else if (q.addSheet) s.tabs[q.addSheet.properties.title] = { id: q.addSheet.properties.sheetId, rows: [] };
        else if (q.updateSpreadsheetProperties) s.title = q.updateSpreadsheetProperties.properties.title;
        else if (q.appendCells) for (const r of q.appendCells.rows) byId(q.appendCells.sheetId).rows.push(r.values.map(cellOf));
        else if (q.updateCells) {
          const { start, rows } = q.updateCells, tab = byId(start.sheetId);
          rows.forEach((r, i) => { const row = tab.rows[start.rowIndex + i] ??= []; r.values.forEach((c, j) => { row[start.columnIndex + j] = cellOf(c); }); });
        } else return json({ error: { status: 'INVALID_ARGUMENT' } }, 400);
      }
      return json({});
    }
    const { tab, c1, r1 } = range(rest_.slice(8));
    body.values[0].forEach((v, i) => { tab.rows[r1 - 1][c1 + i] = v; });
    return json({});
  };

  f.fetch = async (req) => {
    const url = new URL(req.url);
    f.calls.push(req.method + ' ' + url.host + url.pathname);
    if (url.host === 'oauth2.googleapis.com') {
      const p = new URLSearchParams(await req.text());
      if (p.get('grant_type') === 'refresh_token') {
        const sub = p.get('refresh_token').slice(3);
        return f.revoked.has(sub) ? json({ error: 'invalid_grant' }, 400) : json({ access_token: 'at-' + sub, expires_in: 3600 });
      }
      const a = f.authRequests.get(p.get('code'));
      f.authRequests.delete(p.get('code'));
      const challenge = createHash('sha256').update(p.get('code_verifier')).digest('base64url');
      if (!a || challenge !== a.q.get('code_challenge')) return json({ error: 'invalid_grant' }, 400);
      return json({ access_token: 'at-' + a.user.sub, expires_in: 3600, scope: f.scope,
        id_token: 'x.' + Buffer.from(JSON.stringify({ ...a.user, aud: 'cid', email_verified: true, nonce: a.q.get('nonce') })).toString('base64url') + '.y',
        ...(f.grantRefresh || a.q.get('prompt') === 'consent' ? { refresh_token: 'rt-' + a.user.sub } : {}) });
    }
    if (url.host === 'test.supabase.co') {
      if (url.pathname === '/auth/v1/token') {
        const b = await req.json();
        const t = JSON.parse(Buffer.from(b.id_token.split('.')[1], 'base64url'));
        if (createHash('sha256').update(b.nonce).digest('hex') !== t.nonce) return json({ error: 'bad nonce' }, 400);
        const id = 'user-' + t.sub;
        return json({ user: { id, email: t.email, user_metadata: { full_name: t.name } } });
      }
      if (url.pathname.startsWith('/auth/v1/admin/users/') && req.method === 'DELETE') {
        for (const t of ['profiles', 'google_connections', 'subscriptions']) f[t].delete(url.pathname.split('/').pop());
        return json({});
      }
      return rest(req, url);
    }
    if (url.host === 'sheets.googleapis.com') return sheets(req, url);
    if (url.host === 'fcm.googleapis.com') {
      f.pushes.push({ authorization: req.headers.get('authorization'), body: await req.text() });
      return json({}, f.pushGone ? 410 : 200);
    }
    if (url.host === 'graph.facebook.com') {
      if (req.headers.get('authorization') !== 'Bearer wt') return json({ error: { code: 190 } }, 401);
      f.whatsapp.push(await req.json());
      return json({ messages: [{ id: 'w1' }] });
    }
    if (url.host === 'api.razorpay.com') {
      if (f.razorpayDown) return json({}, 500);
      if (req.headers.get('authorization') !== 'Basic ' + btoa(f.razorpayKeys)) return json({ error: { description: 'Authentication failed' } }, 401);
      const [, , kind, id, more] = url.pathname.split('/');
      if (kind === 'orders' && req.method === 'POST') {
        const order = { id: 'order_Test' + String(f.orders.size + 1).padStart(6, '0'), status: 'created', ...await req.json() };
        f.orders.set(order.id, order);
        return json(order);
      }
      if (kind === 'payments' && more === 'capture') {
        const p = f.payments.find((x) => x.id === id), b = await req.json();
        if (p.status !== 'authorized' || b.amount !== p.amount) return json({ error: { description: 'already captured' } }, 400);
        p.status = 'captured';
        return json(p);
      }
      if (!f.orders.has(id)) return json({ error: { description: 'The id provided does not exist' } }, 400);
      return json(more === 'payments' ? { items: f.payments.filter((p) => p.order_id === id) } : f.orders.get(id));
    }
    if (url.host === 'api.stripe.com') {
      const body = req.method === 'POST' ? Object.fromEntries(new URLSearchParams(await req.text())) : {};
      f.stripe.push([req.method, url.pathname, body]);
      if (req.headers.get('authorization') !== 'Bearer rk_test_goodkey1234') return json({ error: { message: 'bad key' } }, 401);
      if (url.pathname === '/v1/checkout/sessions' && req.method === 'POST') return json({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/1' });
      return json(f.stripeSays[url.pathname] || { data: [] });
    }
    if (url.host === 'api-sandbox.gocardless.com') {
      const body = req.method === 'POST' ? await req.json() : {};
      f.gc.push([req.method, url.pathname, body]);
      if (url.pathname === '/billing_requests' && req.method === 'POST') return json({ billing_requests: { id: 'BRQ1' } });
      if (url.pathname === '/billing_request_flows') return json({ billing_request_flows: { authorisation_url: 'https://pay-sandbox.gocardless.com/1' } });
      if (url.pathname === '/subscriptions') return json({ subscriptions: { id: 'SB1' } });
      return json(f.gcSays[url.pathname] || {});
    }
    if (url.host === 'test.dodopayments.com' || url.host === 'live.dodopayments.com') {
      if (req.headers.get('authorization') !== 'Bearer dodo_k') return json({ message: 'no key' }, 401);
      if (url.pathname === '/checkouts') { const b = await req.json(); f.checkouts.push(b); return json({ session_id: 'cks_1', checkout_url: 'https://test.checkout.dodopayments.com/session/cks_1' }); }
      const p = f.dodo.get(url.pathname.split('/').pop());
      return p ? json(p) : json({ message: 'not found' }, 404);
    }
    if (url.host === 'api.resend.com') {
      if (f.emailDown) return json({}, 500);
      f.emails.push({ ...await req.json(), once: req.headers.get('idempotency-key') });
      return json({ id: 'e1' });
    }
    return json({ error: 'unexpected ' + url.host }, 500);
  };
  return f;
}
