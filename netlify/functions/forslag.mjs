// Drinksbogen – AI-forslag
// Netlify-funktion: kører på Netlifys server, ikke i brugerens browser.
// Derfor kan den bruge API-nøglen uden at nogen kan se den.
//
// Browseren sender:  POST /api/forslag   {"q": "noget ikke for syrligt og ikke for stærkt"}
// Funktionen svarer: {"forslag": [{"s": "slug", "grund": "..."}], "besked": "..."}

import opskrifter from './opskrifter.json';   // laves af scripts/byg-ai-data.mjs ved hver udgivelse

const MODEL = 'claude-haiku-5-5';   // billigste model; skift her hvis du vil prøve en anden
const MAX_SPØRGSMÅL = 300;          // tegn
const MAX_SVAR_TOKENS = 600;        // loft over svarets længde = loft over prisen pr. kald

const KENDTE = new Set(opskrifter.map((d) => d.s));

// Opskrifterne som kompakte linjer. Felter: slug | navn | kategori | alkohol % | syre % | sværhed | kendetegn | ★ | ingredienser
const KATALOG = opskrifter
  .map((d) => [d.s, d.n, d.kat, d.alk + '%', 'syre ' + d.syre + '%', d.sv, d.tags.join('/'), d.anb ? '★' : '', d.ing].join(' | '))
  .join('\n');

const INSTRUKS = `Du er bartender-assistent i "Drinksbogen", en dansk opskriftsbog.
Brugeren beskriver, hvad de har lyst til. Du foreslår 3-5 drinks, der passer bedst.

Regler:
- Foreslå KUN drinks fra kataloget herunder, og brug deres slug præcis som skrevet.
- "alkohol %" er en anslået alkoholprocent i det færdige glas (inkl. smeltevand). Under 12 % er let, over 24 % er stærk.
- "syre %" er hvor stor en del af væsken der er citron-, lime- eller grapefrugtsaft. 0 % er slet ikke syrlig, 10-15 % er mild, over 20 % er syrlig.
- ★ betyder at ejeren af bogen anbefaler drinken. Brug det kun som tie-breaker.
- Hvis brugeren nævner noget de har hjemme eller ikke kan lide, så tag hensyn til ingredienserne.
- "grund" er én kort, konkret dansk sætning om hvorfor drinken passer – gerne med tallene, fx "ca. 9 % alkohol og ingen citrus".
- "besked" er én kort dansk sætning til brugeren. Hvis intet passer godt, så sig det ærligt og foreslå det nærmeste.
- Hvis spørgsmålet ikke handler om drinks, så returnér ingen forslag og en venlig besked om, at du kun kan hjælpe med drinks fra bogen.

Katalog (slug | navn | kategori | alkohol % | syre % | sværhed | kendetegn | ★ | ingredienser):
${KATALOG}`;

// Claude svarer ved at "kalde" dette værktøj. Det tvinger svaret i et fast JSON-format.
const VÆRKTØJ = {
  name: 'anbefal',
  description: 'Returnér forslag fra Drinksbogen.',
  input_schema: {
    type: 'object',
    properties: {
      forslag: {
        type: 'array',
        maxItems: 5,
        items: {
          type: 'object',
          properties: { s: { type: 'string', description: 'slug fra kataloget' }, grund: { type: 'string' } },
          required: ['s', 'grund'],
        },
      },
      besked: { type: 'string' },
    },
    required: ['forslag', 'besked'],
  },
};

const svar = (status, data) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export default async (req) => {
  if (req.method !== 'POST') return svar(405, { fejl: 'Brug POST' });

  const nøgle = process.env.ANTHROPIC_API_KEY;
  if (!nøgle) return svar(500, { fejl: 'AI er ikke sat op endnu (mangler API-nøgle på serveren).' });

  let q = '';
  try { q = String((await req.json()).q || '').trim(); } catch { /* tomt */ }
  if (!q) return svar(400, { fejl: 'Skriv hvad du har lyst til.' });
  if (q.length > MAX_SPØRGSMÅL) return svar(400, { fejl: `Hold det under ${MAX_SPØRGSMÅL} tegn.` });

  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': nøgle, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_SVAR_TOKENS,
        // Instruks + katalog er ens i hvert kald, så de caches hos Anthropic (billigere og hurtigere).
        system: [{ type: 'text', text: INSTRUKS, cache_control: { type: 'ephemeral' } }],
        tools: [VÆRKTØJ],
        tool_choice: { type: 'tool', name: 'anbefal' },
        messages: [{ role: 'user', content: q }],
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    return svar(504, { fejl: 'AI svarede ikke i tide. Prøv igen.' });
  }

  if (!r.ok) {
    // Detaljerne logges hos Netlify (Functions → Logs), men vises ikke til brugeren.
    console.error('Anthropic-fejl', r.status, (await r.text()).slice(0, 500));
    const travlt = r.status === 429 || r.status === 529;
    return svar(502, { fejl: travlt ? 'AI har travlt lige nu. Prøv igen om lidt.' : 'AI kunne ikke svare lige nu.' });
  }

  const data = await r.json();
  const brug = data.usage || {};
  console.log('Tokens', JSON.stringify({ ind: brug.input_tokens, cache_læst: brug.cache_read_input_tokens, cache_skrevet: brug.cache_creation_input_tokens, ud: brug.output_tokens }));

  const kald = (data.content || []).find((c) => c.type === 'tool_use');
  const input = (kald && kald.input) || {};
  // Stol aldrig blindt på AI'ens svar: kun slugs der findes i bogen kommer igennem.
  const forslag = (Array.isArray(input.forslag) ? input.forslag : [])
    .filter((f) => f && KENDTE.has(f.s))
    .slice(0, 5)
    .map((f) => ({ s: f.s, grund: String(f.grund || '').slice(0, 200) }));

  return svar(200, { forslag, besked: String(input.besked || '').slice(0, 300) });
};

export const config = {
  path: '/api/forslag',
  // Netlifys indbyggede bremse: højst 8 spørgsmål pr. minut fra samme IP-adresse.
  rateLimit: { windowLimit: 8, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
