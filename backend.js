'use strict';
/* Sign-in, saving and live updates through Supabase. app.js asks for these with claude.use(name). */
{
const sb = supabase.createClient(KBE.url, KBE.key), $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let role = null, me = null, signedIn, ready = new Promise(r => signedIn = r);
const subs = [];
const err = e => ({ code: e?.code === '42501' || e?.code === '23514' ? 'invalid_argument' : 'unavailable', message: e?.message || '' });

async function load(coll) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('docs').select('path,data').eq('coll', coll).order('path').range(from, from + 999);
    if (error) throw err(error);
    all.push(...data);
    if (data.length < 1000) return { docs: all.map(d => ({ id: d.path.slice(coll.length + 1), exists: true, data: () => d.data })), metadata: { fromCache: false } };
  }
}
const seq = {};
async function refresh(coll) {
  const n = seq[coll] = (seq[coll] || 0) + 1;
  let snap;
  for (let i = 0; ; i++) try { snap = await load(coll); break } catch (e) { if (i > 5) return console.warn(e); await new Promise(r => setTimeout(r, 1000 * 2 ** i)) }
  if (n === seq[coll]) subs.filter(s => s[0] === coll).forEach(s => s[1](snap));
}
const timers = {};
const soon = coll => { clearTimeout(timers[coll]); timers[coll] = setTimeout(() => refresh(coll), 250) };
const db = {
  collection: c => ({ onSnapshot(f) { subs.push([c, f]); refresh(c) } }),
  doc: path => ({
    async set(data) { const { error } = await sb.from('docs').upsert({ path, data, updated_at: new Date().toISOString() }); if (error) throw err(error); await refresh(path.split('/')[0]) },
    async update(patch) { const { error } = await sb.rpc('merge_doc', { p: path, patch }); if (error) throw err(error); await refresh(path.split('/')[0]) }
  })
};
function live() {
  sb.channel('docs').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => { const x = p.new?.path || p.old?.path; if (x) soon(x.split('/')[0]) })
    .subscribe(s => { if (s === 'SUBSCRIBED') ['editions', 'rows', 'contacts'].forEach(soon) });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ['editions', 'rows', 'contacts'].forEach(soon) });
}
const user = { can: async () => role === 'admin' || role === 'editor' };
const downloads = { async save({ filename, data }) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' })); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) } };
window.claude = { use: async n => { await ready; return { db, user, downloads }[n] || null } };

/* ---------- sign-in ---------- */
function gate(msg, out) {
  document.body.classList.add('gate');
  $('#gate').innerHTML = `<div class="wrap"><img src="img/elephant.png" alt="" width="325" height="618"><form id="login"><h1>Kerala Blog Express portal</h1>${out ? `<p>${msg}</p><button type="button" data-b="out">Sign out</button>` : `<p>Sign in with the account your portal admin gave you.</p><label>Email<input id="l-email" type="email" autocomplete="username" required></label><label>Password<input id="l-pass" type="password" autocomplete="current-password" required></label><p id="l-msg" role="alert" class="late">${esc(msg || '')}</p><button id="l-go">Sign in</button><p class="mut">Forgotten your password? Ask your admin to set a new one.</p>`}</form></div>`;
}
async function enter(session) {
  if (!session) return gate();
  const { data, error } = await sb.from('members').select('role,email').eq('user_id', session.user.id).maybeSingle();
  if (error) return gate('The portal could not be reached. Reload the page to try again.', true);
  if (!data) return gate('This account has no access to the portal yet. Ask your admin to add you.', true);
  me = session.user; role = data.role;
  document.body.classList.remove('gate'); $('#gate').innerHTML = '';
  $('#people').hidden = role !== 'admin'; $('#account').hidden = false;
  signedIn(); live();
}
/* ---------- people and account ---------- */
const dlg = $('#acct');
const call = async body => { const { data, error } = await sb.functions.invoke('members', { body }); if (!error) return data; let m = 'That did not work. Try again.'; try { m = (await error.context.json()).error || m } catch {} throw new Error(m) };
const say = (m, bad) => { const p = $('#a-msg'); if (p) { p.textContent = m; p.className = 'w ' + (bad ? 'late' : '') } };
async function people(note) {
  const { data = [] } = await sb.from('members').select('user_id,email,role').order('email');
  dlg.innerHTML = `<form id="addp"><h2 class="w">People</h2><div class="w">${(data || []).map(p => `<div class="r pp"><div class="n"><b>${esc(p.email)}</b></div>${p.user_id === me.id ? '<span class="mut">You, admin</span>' : `<select data-b="role" data-id="${p.user_id}" aria-label="Role of ${esc(p.email)}">${['viewer', 'editor', 'admin'].map(r => `<option${r === p.role ? ' selected' : ''}>${r}</option>`).join('')}</select><button type="button" class="t" data-b="newpass" data-id="${p.user_id}" data-e="${esc(p.email)}">Set password</button><button type="button" class="d" data-b="remove" data-id="${p.user_id}">Remove</button>`}</div>`).join('')}</div>
  <h3 class="w">Add a person</h3><label>Email<input id="a-email" type="email" required></label><label>Role<select id="a-role"><option>viewer</option><option selected>editor</option><option>admin</option></select></label><label class="w">Temporary password, 10 characters or more<input id="a-pass" type="text" autocomplete="off" minlength="10" required></label>
  <p class="w mut">Viewers can read everything except contacts. Editors can change the plan. Give the person their password yourself; they can change it under Account.</p><p id="a-msg" class="w" role="status">${esc(note || '')}</p><div class="act w"><button type="button" class="q" data-b="close">Close</button><button>Add person</button></div></form>`;
  if (!dlg.open) dlg.showModal();
}
function pass(id, email) {
  dlg.innerHTML = `<form id="pw" data-id="${esc(id || '')}"><h2 class="w">${id ? 'Set a new password' : 'Account'}</h2><p class="w">${esc(email || me.email)}${id ? '' : ', ' + esc(role)}</p><label class="w">New password, 10 characters or more<input id="p-new" type="${id ? 'text' : 'password'}" autocomplete="${id ? 'off' : 'new-password'}" minlength="10" required></label><p id="a-msg" class="w" role="status"></p><div class="act w">${id ? '' : '<button type="button" class="d" data-b="out">Sign out</button>'}<button type="button" class="q" data-b="close">Close</button><button>Save password</button></div></form>`;
  if (!dlg.open) dlg.showModal();
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('button[data-b]'); if (!b) return; const k = b.dataset.b;
  if (k === 'people') people(); else if (k === 'account') pass(); else if (k === 'close') dlg.close();
  else if (k === 'out') { await sb.auth.signOut({ scope: 'local' }); location.reload() }
  else if (k === 'newpass') pass(b.dataset.id, b.dataset.e);
  else if (k === 'remove') { if (b.textContent !== 'Confirm') { b.textContent = 'Confirm'; return } b.disabled = true; try { await call({ action: 'remove', user_id: b.dataset.id }); people('Removed.') } catch (e) { b.disabled = false; say(e.message, 1) } }
});
document.addEventListener('change', async ev => { const t = ev.target; if (t.dataset.b !== 'role') return; try { await call({ action: 'role', user_id: t.dataset.id, role: t.value }); say('Role changed.') } catch (e) { people(e.message) } });
/* Capture phase: these forms never reach app.js. */
document.addEventListener('submit', async ev => {
  const f = ev.target; if (!['login', 'addp', 'pw'].includes(f.id)) return;
  ev.preventDefault(); ev.stopImmediatePropagation(); const b = f.querySelector('.act button:last-child, #l-go'); b.disabled = true;
  try {
    if (f.id === 'login') { const { data, error } = await sb.auth.signInWithPassword({ email: $('#l-email').value.trim(), password: $('#l-pass').value }); if (error) { $('#l-msg').textContent = error.status === 400 ? 'Email or password is not right.' : 'Could not sign in. Check your connection and try again.' } else await enter(data.session) }
    else if (f.id === 'addp') { await call({ action: 'add', email: $('#a-email').value.trim(), password: $('#a-pass').value, role: $('#a-role').value }); await people('Added.') }
    else if (f.dataset.id) { await call({ action: 'password', user_id: f.dataset.id, password: $('#p-new').value }); await people('Password changed.') }
    else { const { error } = await sb.auth.updateUser({ password: $('#p-new').value }); if (error) throw error; f.reset(); say('Password changed.') }
  } catch (e) { say(e.message, 1) } finally { b.disabled = false }
}, true);
sb.auth.getSession().then(({ data }) => enter(data.session), () => gate());
}
