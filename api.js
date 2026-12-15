// Set API_URL to the Apps Script web app /exec URL after deploying the backend.
// For local testing, ?api=local uses the mock server on the same origin.
const API_URL = (new URLSearchParams(location.search).get('api') === 'local')
  ? location.origin + '/'
  : 'https://script.google.com/macros/s/AKfycbxxVmnWCVx_DQtbkZm396zpRVBBGUSURUfjZkeiEktI_8UZ5dFRrxkJULFJzeU-IPjj/exec';

async function api(action, data) {
  const res = await fetch(API_URL, { method: 'POST', body: JSON.stringify(Object.assign({ action }, data || {})) });
  const j = await res.json();
  if (!j.ok) throw new Error(j.error || 'Error');
  return j;
}
const qs = k => new URLSearchParams(location.search).get(k);
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const fmtQ = v => Number.isInteger(v) ? String(v) : (Math.round(v * 100) / 100).toString();
const pad = n => String(n).padStart(2, '0');
const isoDate = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function nice(s) { const d = parseDate(s); return DIAS[d.getDay()] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()]; }
function tomorrow() { const d = new Date(); d.setDate(d.getDate() + 1); return isoDate(d); }
function niceTs(ts) { if (!ts) return ''; const [d, t] = ts.split(' '); const [y, m, dd] = d.split('-'); return dd + '/' + m + '/' + y + ' ' + (t || ''); }
const UNITS = { kg: ['kg', 'kg', 0.5, 'Kilos'], pza: ['pza', 'pzas', 1, 'Piezas'], manojo: ['manojo', 'manojos', 1, 'Manojos'], domo: ['domo', 'domos', 1, 'Domos'], costal: ['costal', 'costales', 1, 'Costales'], caja: ['caja', 'cajas', 1, 'Cajas'], lata: ['lata', 'latas', 1, 'Latas'], bote: ['bote', 'botes', 1, 'Botes'], bolsa: ['bolsa', 'bolsas', 1, 'Bolsas'], lt: ['lt', 'lts', 1, 'Litros'], paquete: ['paq', 'paqs', 1, 'Paquetes'],
  g: ['g', 'g', 100, 'Gramos'], ml: ['ml', 'ml', 100, 'Mililitros'] };
const U = u => UNITS[u] || [u, u, 1, u.charAt(0).toUpperCase() + u.slice(1)];
const ul = (u, q) => q == 1 ? U(u)[0] : U(u)[1];
// big <-> small unit conversion (kg<->g, lt<->ml); returns q unchanged for any other pair
const BIGU = { g: 'kg', ml: 'lt' };
function convQ(from, to, q) {
  const f = from === 'l' ? 'lt' : from, t = to === 'l' ? 'lt' : to;
  if (BIGU[f] === t) return q / 1000;
  if (BIGU[t] === f) return q * 1000;
  return q;
}
// localStorage helpers: never throw (private mode, quota, corrupt JSON)
const lget = k => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
const lset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
