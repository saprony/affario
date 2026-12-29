# AGENTS.md — AFFARIO

## 1. Obiettivo del progetto

AFFARIO è un'applicazione web che aiuta l'utente a decidere QUANDO acquistare un prodotto online.

La domanda principale a cui AFFARIO deve rispondere è:

"È un buon momento per comprare oppure conviene aspettare?"

AFFARIO non deve diventare un generico comparatore di prezzi, sito di coupon o portale di recensioni.

Principio di prodotto:

"Gli affari non si trovano... si aspettano!"

Sottotitolo:

"Scegli il momento giusto per comprare."


## 2. Priorità assoluta

La priorità attuale è completare una V1 funzionante.

Regola fondamentale:

PRIMA FUNZIONA. POI SI OTTIMIZZA.

Lavorare su UNA SOLA FUNZIONE ALLA VOLTA.

Non aggiungere autonomamente:
- nuove funzionalità;
- nuove pagine;
- nuove dipendenze;
- refactoring non richiesti;
- miglioramenti grafici non richiesti;
- funzionalità "utili in futuro".

Se durante un'attività emerge un'idea aggiuntiva, non implementarla.


## 3. Metodo di lavoro

Per ogni richiesta:

1. leggere prima i file interessati;
2. comprendere il funzionamento esistente;
3. modificare soltanto ciò che serve alla richiesta;
4. preservare tutto ciò che già funziona;
5. controllare eventuali errori TypeScript/build;
6. comunicare chiaramente quali file sono stati modificati.

Non modificare file estranei alla funzione richiesta.

Non cambiare decisioni di prodotto senza esplicita autorizzazione.

Se una richiesta è ambigua o può modificare una logica importante di AFFARIO, chiedere conferma prima di implementare.


## 4. Sicurezza del progetto

Non eseguire autonomamente:

- git commit
- git push
- deploy
- modifiche a Vercel
- modifiche DNS
- cancellazioni importanti
- installazione di nuovi pacchetti

a meno che siano stati esplicitamente richiesti.

Non modificare credenziali, token, file segreti o variabili d'ambiente senza autorizzazione.

Non esporre mai secret key nel codice client.


## 5. Stack attuale

AFFARIO utilizza:

- Next.js
- React
- TypeScript
- App Router
- Tailwind CSS
- Git / GitHub
- Vercel

Il progetto deve rimanere semplice e mantenibile.


## 6. Architettura attuale

Principali aree:

- app/ → pagine e coordinamento dell'applicazione
- components/ → componenti React
- data/ → dati locali provvisori
- lib/ → logica applicativa/calcoli
- types/ → tipi TypeScript
- services/ → servizi server-side, catalogo e integrazioni
- public/ → asset statici
- docs/ → documentazione del progetto

Componenti principali del frontend pubblico:

- `app/page.tsx` rende `components/DemoHome.tsx`, che coordina ricerca e analisi.
- `components/Hero.tsx` presenta AFFARIO e il campo di ricerca.
- `components/ProductList.tsx` mostra le famiglie di prodotto.
- `components/ProductVariantSelector.tsx` guida la scelta della variante e
  individua l'ASIN esatto.
- `components/ProductPriceAnalysis.tsx` presenta l'analisi reale.

`components/AnalysisCard.tsx` e `data/products.ts` restano nel repository come
riferimenti della demo storica. I tipi del flusso pubblico di ricerca e
analisi sono in `types/productSearch.ts` e `types/productAnalysis.ts`.
L'adapter Keepa usa anche il tipo `Product` definito in `types/product.ts`.

Calcolo risparmio:

- lib/calculatePotentialSavings.ts


## 7. Regole di sviluppo

Preferire:

- codice semplice;
- funzioni piccole;
- nomi descrittivi;
- TypeScript tipizzato;
- componenti con una responsabilità chiara;
- Tailwind CSS;
- soluzioni facili da mantenere.

Evitare:

- file eccessivamente grandi;
- duplicazione di logica;
- business logic dispersa nei componenti;
- dipendenze inutili;
- over-engineering;
- implementazioni premature.


## 8. Mobile first

AFFARIO deve essere progettato mobile-first.

Ogni modifica dell'interfaccia deve funzionare correttamente almeno su:

- smartphone;
- desktop.

Non sacrificare l'usabilità mobile per miglioramenti desktop.


## 9. Ricerca prodotti — stato attuale

`DemoHome` usa la ricerca reale `GET /api/search/products?q=...`. Per le
query testuali il backend combina il catalogo AFFARIO su Supabase e la
ricerca tramite Keepa. Un ASIN esatto già nel catalogo può evitare la
ricerca esterna.

Flusso pubblico **ricerca reale → famiglia → variante → ASIN esatto →
analisi**. La lookup `GET /api/products/[asin]` parte con l'azione
esplicita **Analizza il prezzo** dopo aver individuato la variante.

La demo storica filtrava `data/products.ts` per titolo, marca e categoria.
Quel catalogo resta provvisorio. Non considerarlo un database di produzione.

Non implementare integrazioni esterne se non richiesto.

Per lo stato architetturale corrente fare riferimento a:

docs/AFFARIO_PROJECT_STATE.md


## 10. Analisi prodotto

In modalità FULL, `ProductPriceAnalysis` mostra, secondo la disponibilità
dei dati:

- ultimo prezzo rilevato della Buy Box;
- minimo e media Buy Box degli ultimi 90 giorni;
- Affario Score;
- verdetto;
- Consiglio Affario;
- Risparmio Potenziale e Prezzo Obiettivo AFFARIO quando applicabili.

L'analisi reale usa lo Score deterministico V1. Lo Score dei dati demo resta
provvisorio e la formula definitiva resta da validare sui dati reali.

Non inventare o sostituire autonomamente l'algoritmo definitivo dell'Affario Score.

La decisione operativa è **FULL con ALERT OFF**. Production usa l'override
`NEXT_PUBLIC_AFFARIO_PUBLIC_MODE=full`. Senza override valido il fallback
di Production è REVIEW. FULL governa i dati mostrati nell'analisi.
L'abilitazione degli alert è separata. Creazione pubblica, monitoraggio e
Cron restano disattivati fino a una futura decisione esplicitamente autorizzata.


## 11. Risparmio Potenziale

Regola attuale:

Il Prezzo Obiettivo AFFARIO è il 25° percentile della Buy Box degli ultimi 90
giorni, ponderato per la durata dei prezzi osservati.

Negli ultimi 90 giorni la durata effettiva di Buy Box valida si somma anche
su intervalli discontinui, senza arrotondamenti preventivi. Le soglie sono
inclusive:

- 7 giorni per Affario Score e consiglio;
- 45 giorni per Risparmio Potenziale e Prezzo Obiettivo;
- 63 giorni per l'ammissione alle vetrine, fermi gli altri criteri DD-005.

Il calcolo usa lo stato Buy Box precedente al cutoff quando disponibile.
Gli intervalli sconosciuti o senza prezzo sono esclusi dalla durata valida
e dalla distribuzione dei prezzi. Per il target servono un prezzo corrente
valido e una serie non troncata. Non sono richiesti un prezzo al cutoff
o un numero minimo di osservazioni.

Il Prezzo Obiettivo viene arrotondato al multiplo di 5 € più vicino soltanto
dopo il calcolo statistico.

Risparmio Potenziale:

prezzo attuale - prezzo obiettivo Affario.

Il Risparmio Potenziale è mostrato soltanto quando il risultato è positivo. Se
il prezzo attuale è minore o uguale al target, lo stato è `NOT_APPLICABLE` e
non vengono mostrati né "0 €" né un Prezzo Obiettivo consumer.

Prezzo Obiettivo e Risparmio Potenziale descrivono lo storico osservato: non
sono previsioni temporali né promesse di raggiungimento.


## 12. Fasce Affario Score

Le fasce attuali sono:

- 80–100 → Ottimo momento per acquistare
- 65–79 → Buon prezzo
- 50–64 → Prezzo nella media
- 0–49 → Conviene aspettare

Non modificare queste fasce senza richiesta esplicita.


## 13. UX

AFFARIO deve interpretare i dati per l'utente.

Non costringere l'utente a interpretare statistiche complesse.

Per la V1:

- niente grafici dei prezzi;
- niente funzionalità decorative non necessarie;
- interfaccia semplice;
- messaggi comprensibili;
- priorità al verdetto e al consiglio.


## 14. Amazon

Il pulsante "Compra ora su Amazon" fa parte della V1.

Non implementare scraping di Amazon.

Non inventare prezzi o disponibilità reali.

Non implementare API Amazon o link di affiliazione reali finché non viene richiesto esplicitamente.


## 15. Documentazione

Prima di modificare decisioni importanti del prodotto, consultare quando necessario:

docs/PRODUCT_BIBLE.md
docs/PROJECT_RULES.md

La [Visione Futura](docs/AFFARIO_VISIONE_FUTURA.md) orienta la progettazione.
Implementazione e nuova raccolta di dati richiedono autorizzazione separata.

Le decisioni documentate hanno precedenza sulle supposizioni.


## 16. Regola finale

Se una modifica non è necessaria per completare la funzione richiesta:

NON FARLA.

Se qualcosa funziona già:

NON RISCRIVERLO senza una ragione concreta.

Obiettivo: portare AFFARIO a una V1 realmente funzionante senza dispersione.
