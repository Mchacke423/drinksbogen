# Drinksbogen

Statisk opskriftsbog (index.html) med en AI-funktion, der foreslår drinks ud fra en beskrivelse.

## Sådan hænger det sammen

| Fil | Hvad den gør |
|---|---|
| `index.html` | Hele siden. Knappen "Spørg AI" sender teksten til `/api/forslag`. |
| `sw.js` | Offline-cache. Hæv `drinks-vN` ved hver ændring af index.html. |
| `scripts/byg-ai-data.mjs` | Køres af Netlify ved hver udgivelse. Læser opskrifterne i index.html og skriver `netlify/functions/opskrifter.json` (med anslået alkohol % og syre %). |
| `netlify/functions/forslag.mjs` | Serverfunktionen. Kalder Claude med API-nøglen og returnerer 3-5 forslag. Kun slugs fra bogen slipper igennem. |
| `netlify.toml` | Fortæller Netlify, hvordan siden bygges. |

## Hemmeligheder

API-nøglen ligger **kun** i Netlify som miljøvariablen `ANTHROPIC_API_KEY`
(Site configuration → Environment variables). Den må aldrig stå i en fil i dette repo.

## Beskyttelse af API-pengene

- Højst 8 spørgsmål pr. minut pr. IP (Netlify rate limit i `forslag.mjs`).
- Svar er begrænset til 600 tokens.
- Udgiftsloft sættes i Anthropic Console → Limits.

## Se hvad det koster

Netlify → Logs → Functions → `forslag` viser tokens pr. kald.
