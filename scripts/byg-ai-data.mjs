// Byg-trin: læser opskrifterne i index.html og skriver en kort udgave,
// som AI-funktionen sender med til Claude.
// Køres automatisk af Netlify ved hver udgivelse (se netlify.toml),
// så AI'en altid kender præcis de opskrifter, der står i bogen.
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
// Sidens kode ligger i en (function(){ ... })(); – vi pakker den ud, så variablerne kan læses.
const krop = script.trim().replace(/^\(function\(\)\{/, '').replace(/\}\)\(\);?$/, '');

// Siden forventer en browser. Vi giver den en "attrap", der aldrig fejler,
// så opskrifterne og hjælpefunktionerne (abv, tags, level) kan bruges i Node.
function attrap() {
  const f = function () { return p; };
  const p = new Proxy(f, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === Symbol.iterator ? [][Symbol.iterator] : p),
    set: () => true,
    apply: () => p,
    construct: () => p,
    has: () => false,
  });
  return p;
}
const ctx = { document: attrap(), window: attrap(), localStorage: attrap(), navigator: attrap(), location: attrap(),
  setTimeout: () => 0, clearTimeout: () => 0, requestAnimationFrame: () => 0, console };
vm.createContext(ctx);
try { vm.runInContext(krop, ctx); } catch (e) { console.warn('Advarsel fra sidens kode (normalt ufarligt):', e.message); }

const { R, abv, tags, level, LEVELS, RECSET } = vm.runInContext('({R, abv, tags, level, LEVELS, RECSET})', ctx);
if (!Array.isArray(R) || R.length < 50) throw new Error('Kunne ikke læse opskrifterne fra index.html');

const SYRE = { lemon: 1, lime: 1, grapefruit: 1, yuzu: 1 };
const tagVol = vm.runInContext('tagVol', ctx);

const ud = R.map((d) => {
  let vol = 0, syre = 0;
  d.i.forEach((x) => { if (x[3]) return; const v = tagVol(x) || 0; vol += v; if (SYRE[x[2]]) syre += v; });
  const a = abv(d);
  return {
    s: d.s,
    n: d.n,
    kat: d.k || '',
    alk: a ? Math.round(a) : 0,                       // anslået % alkohol i glasset
    syre: vol ? Math.round((syre / vol) * 100) : 0,   // citrussaft i % af væsken
    sv: LEVELS[level(d)] || '',
    tags: tags(d),
    anb: RECSET[d.s] ? 1 : 0,
    ing: d.i.filter((x) => !x[3]).map((x) => (x[0] ? x[0] + ' ' : '') + x[1]).join(', '),
  };
});

fs.mkdirSync(new URL('../netlify/functions/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../netlify/functions/opskrifter.json', import.meta.url), JSON.stringify(ud));
console.log(`AI-data: ${ud.length} opskrifter skrevet`);
