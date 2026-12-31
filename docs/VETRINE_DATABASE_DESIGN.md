# Vetrine AFFARIO — Progettazione tecnica del database

## Stato e riferimenti

La Fase 2C.9 consolida la proposta tecnica 2C e le decisioni 2C.1–2C.8.
L'alternativa A è il riferimento approvato in via preliminare. Tabelle,
colonne, vincoli e procedure qui descritti costituiscono una proposta. La Fase
2G è riservata all'approvazione dello schema fisico. Le Vetrine sono da
implementare. Il perimetro operativo resta **FULL con ALERT OFF**, con
Monitoring e Cron invariati.

- [Product Bible e DD-005](PRODUCT_BIBLE.md) — regole di prodotto ed economiche.
- [Piano Vetrine V2.2](VETRINE_AFFARIO.md) — regole editoriali e operative, incluse le decisioni 2B.
- [Visione Futura](AFFARIO_VISIONE_FUTURA.md) — misurazione e prospettiva predittiva.
- [Stato progetto](AFFARIO_PROJECT_STATE.md) — evidenze, gate e roadmap.

## Alternative e riuso

| Aspetto | A — Lancio | B — Estensione |
| --- | --- | --- |
| Strutture nuove | 12 | 14 con provenienza avanzata e versioni delle osservazioni |
| Integrità editoriale | Vincoli e transazioni sulle posizioni | Stessi invarianti |
| Provenienza | Snapshot Keepa e valutazioni immutabili | Riferimenti per acquisizione e ricostruzione delle revisioni |
| Costo e complessità | Minori scritture, meno operazioni e privilegi da gestire | Più scritture, spazio e manutenzione, minore lavoro di migrazione per una seconda fonte |
| Uso consigliato | V1 con Keepa | Quando fonti, licenze o necessità di ricostruzione lo giustificano |

Il perimetro conta **13 tabelle pubbliche esistenti, 10 strutture utili di
cui 8 dirette e 2 indirette, 12 nuove tabelle V1 proposte, 2 estensioni
consigliate e 3 strutture statistiche future**. Le ultime tre sono comuni
alla roadmap delle due alternative. Lo schema remoto non è stato nuovamente
verificato. I conteggi della Fase 2A.1 sono evidenze storiche.

| Esistente | Uso e limite |
| --- | --- |
| `products`, `product_variants` | Identità ASIN e attributi. Metadati aggiornabili. Il parent ASIN aiuta a raggruppare e la famiglia commerciale va verificata. |
| `buybox_price_history` | Prezzi Buy Box e spedizione nel tempo. Paginazione e controllo di completezza indispensabili. Un aggiornamento dello stesso punto può sostituire il valore precedente. |
| `keepa_snapshots`, `keepa_raw_latest` | Prezzo, statistiche e dati originali. Il raw disponibile è l'ultima versione. La valutazione conserva i flag utilizzati all'epoca. |
| `keepa_runtime_state`, `distributed_leases`, `abuse_rate_limits` | Telemetria, coordinamento e limiti. Servono un registro dei costi, un controllo della generazione del lease e ambiti amministrativi distinti. |
| `product_search_query_cache`, `affario_pilot_metrics_daily` | Riuso indiretto di candidature e indicatori aggregati generali. Nessuna misura affidabile della domanda per ASIN. |
| `keepa_history_points`, `price_alerts`, `price_history` | Fuori dal perimetro Vetrine. Dati personali degli alert separati. |

La V1 riusa i servizi di persistenza, normalizzazione e lookup come punti
d'integrazione, senza richiedere nuove colonne obbligatorie nel flusso
ordinario. La persistenza Keepa esegue più scritture successive. Prima
di applicare una valutazione verificare coerenza tra snapshot, raw e storico,
anche dopo un'interruzione a metà acquisizione.

## Modello relazionale proposto

Nelle specifiche `id` è un `bigint` generato salvo diversa indicazione,
`T` è `timestamptz`, `?` indica nullabilità, `rev` è `bigint` iniziale 1.
Gli altri campi sono obbligatori e forniti esplicitamente salvo default
indicato. Importi in `integer` centesimi EUR e durate in secondi. I codici
di stato sono `text` con valori ammessi versionati. `created_at` e
`updated_at` sono `T` inizializzati al tempo DB. Gli indici elencati
oltre a PK e unicità coprono letture operative, relazioni o pulizia. Le
chiavi dell'archivio impediscono per default eliminazioni implicite.
La sezione [Conservazione](#conservazione-2c4) specifica le durate da simulare.

### Tabelle V1 — classe A

| Tabella e finalità | Colonne proposte | Chiavi, vincoli e indici | Origine, accesso e cancellazione |
| --- | --- | --- | --- |
| `showcase_categories` — tassonomia | `id`, `code text`, `name text`, `parent_id bigint?`, `enabled bool=true`, `display_order smallint=0`, `min_avg90_cents integer?`, `initial_min_avg90_cents integer?`, `prefer_diversification bool?`, `published_limit, reserve_limit, opportunity_limit smallint?`, `rev`, `created_at, updated_at` | PK id, codice unico, padre FK e indicizzato. Due livelli senza cicli, sette radici previste, soglia obbligatoria alla radice. Null in sottocategoria abilita ereditarietà. Quote effettive 0–5, iniziali 5 per sezione. | Configurazione amministrativa, letture frequenti e scritture rare. Disattivare le voci referenziate. |
| `showcase_brands` — marchi editoriali | `id`, `code, name, normalized_name text`, `aliases text[]=[]`, `enabled bool=true`, `rev`, `created_at, updated_at` | PK id, codice e nome normalizzato unici. Alias ambigui e affiliazioni commerciali da verificare. | Configurazione amministrativa, letture frequenti. Disattivazione prima dell'eventuale cancellazione esplicita. |
| `showcase_category_brands` — associazioni e priorità | `category_id, brand_id bigint`, `priority text=NORMAL`, `enabled bool=true`, `rev`, `created_at, updated_at` | PK categoria/marchio, FK alle due anagrafiche, indice inverso per marchio. Priorità alta, normale o ridotta. | Lettura a ogni pianificazione, modifica occasionale. Disattivare le associazioni e conservare l'audit. |
| `showcase_settings` — parametri condivisi | `id smallint=1`, `config_version bigint=1`, `published_duration_sec, reserve_duration_sec integer=259200`, `opportunity_duration_sec, top_duration_sec, grace_duration_sec integer=86400`, `published_refresh_sec integer=3600`, `day_validity_sec integer=5400`, `review_times time[]=[06:00,12:00,18:00]`, `timezone text=Europe/Rome`, `vacation_started_at T?`, `paused_total_sec bigint=0`, `operational_parameters jsonb={}`, `updated_at` | PK singleton. Durate e frequenze validate, proprietà JSONB ammesse esplicitamente. | Configurazione iniziale e modifiche amministrative, letture frequenti. Un record corrente, versioni nell'audit. |
| `showcase_evaluations` — valutazioni anche scartate | Dettaglio sotto | PK id, chiave idempotente unica, FK ad ASIN, snapshot, categoria, sottocategoria e marchio. Indici ASIN/tempo, categoria/tempo e snapshot. Indice parziale per esiti idonei se richiesto dalle query. | Elaborazioni AFFARIO, scritture a valutazione, letture operative e analitiche. Append-only salvo cancellazione autorizzata. |
| `showcase_offers` — episodi commerciali | `id`, `asin text`, `category_id, brand_id bigint`, `subcategory_id bigint?`, `family_key text`, `opening_evaluation_id, latest_evaluation_id bigint`, `started_at, last_checked_at T`, `last_checked_cents integer?`, `economic_status text`, `valid_until, closed_at T?`, `close_reason text?`, `rev`, `created_at, updated_at` | PK id, FK al prodotto, classificazione e valutazioni coerenti per ASIN. Un solo episodio aperto per ASIN. Indici categoria/stato e scadenze attive. | Motore, scrittura a controllo pertinente. Archivio degli episodi chiusi. |
| `showcase_positions` — collocazione corrente | `id`, `offer_id, category_id bigint`, `section text`, `position smallint`, `assigned_at T`, `editorial_deadline_sec bigint`, `grace_deadline_sec bigint?`, `publication_price_cents, last_renewal_price_cents integer?`, `last_renewed_at T?`, `approval_evaluation_id bigint?`, `reviewed_identity_at T?`, `editorial_override_reason text?`, `top_rank smallint?`, `top_assigned_at T?`, `top_deadline_sec bigint?`, `rev`, `created_at, updated_at` | PK id, FK offerta unica, categoria coerente, FK valutazione. Unicità categoria/sezione/posizione, posizioni 1–5. Rango Top 5 unico 1–5, solo pubblicati idonei; altri vincoli transazionali sotto. | Letture pubbliche e amministrative, scritture a movimento. Rimozione della posizione con evento contestuale. |
| `showcase_exclusions` — esclusioni e riabilitazioni | `id`, `scope text`, `asin, family_key text?`, `offer_id bigint?`, `excluded_price_cents integer?`, `reason_code text`, `created_by uuid?`, `effective_at T`, `ended_at T?`, `end_reason text?`, `rev` | PK id, FK prodotto, offerta e membro ove presenti. Chiave e prezzo obbligatori secondo ambito. Unicità parziali e indici per esclusioni attive di offerta, ASIN o famiglia. | Scrittura editoriale, lettura a candidatura. Conservazione delle esclusioni attive e audit delle concluse. |
| `showcase_events` — audit e versioni | `id`, `event_key, event_type, actor_type, entity_type, entity_key text`, `actor_id uuid?`, `offer_id, evaluation_id, category_id, operation_id bigint?`, `previous_state, new_state jsonb?`, `reason_code text?`, `config_version bigint?`, `occurred_at T=now` | PK id, chiave evento unica, FK contestuali. Indici tempo, offerta/tempo e categoria/tempo. | Scrittura nella transazione editoriale o amministrativa. Payload minimo con differenze approvate, senza copie sorgente. |
| `showcase_operations` — pianificazione, tentativi e contabilità | Dettaglio sotto | PK id, FK autocorrelata, prodotto, categoria e offerta ove presenti. Unicità operazione logica/tentativo, una esecuzione attiva per operazione, identificativo richiesta univoco per fonte ove disponibile. | Scritture frequenti dal pianificatore e dalle verifiche. Pulizia dei log separata dalla durata dei movimenti contabili. |
| `showcase_notifications` — centro notifiche | `id`, `deduplication_key, notification_type, severity text`, `category_id, offer_id, operation_id bigint?`, `asin text?`, `details jsonb={}`, `first_seen_at, last_seen_at T`, `occurrences integer=1`, `acknowledged_at, resolved_at T?`, `updated_at` | PK id, FK contestuali, unicità parziale della chiave aperta e indice gravità/data per notifiche aperte. Gravità Informativo, Attenzione, Critico. | Scrittura sulle anomalie con accorpamento delle ricorrenze, lettura amministrativa. Nessuna email prevista. |
| `showcase_members` — elenco amministrativo | `user_id uuid`, `role text`, `enabled bool=false`, `rev`, `created_at, updated_at` | PK e FK a `auth.users`. Un solo amministratore attivo in V1 con gli altri profili inattivi. | Lettura a ogni azione protetta, modifiche eccezionali. Disattivare prima di eliminare un account e trattare separatamente i riferimenti di audit. |

#### Colonne di valutazioni e operazioni

| Gruppo | Colonne proposte |
| --- | --- |
| Valutazione — identificazione e provenienza | `id`, `asin text`, `category_id, subcategory_id, brand_id, snapshot_id bigint?`, `family_key text?`, `provider, origin, evaluation_key text`, `observed_at T?`, `acquired_at, evaluated_at, knowledge_cutoff_at T`, `source_revision text?` |
| Valutazione — importi e storico | `price_cents, shipping_cents, total_cents, avg90_cents, min90_cents, required_avg90_cents, previous_min_cents integer?`, `availability, history_quality text`, `previous_min_at, continuous_period_start, history_start_at, history_end_at T?`, `record_class text?`, `record_improvement_pct numeric(12,6)?`, `record_evidence jsonb={}`, `valid_buybox_seconds_90, unavailable_seconds_90, unknown_seconds_90 bigint?`, `history_truncated bool?` |
| Valutazione — esito | `score smallint?`, `advice_code text?`, `target_cents, potential_savings_cents integer?`, `savings_status, identity_status, image_status, result text`, `is_redirect_asin bool?`, `anomaly_codes, reason_codes text[]=[]`, `algorithm_version, rules_version text`, `config_version bigint`, `valid_until T?`, `created_at` |
| Operazione — identità e pianificazione | `id`, `logical_key, operation_type, trigger_type, status text`, `attempt_no smallint=1`, `parent_operation_id, category_id, offer_id bigint?`, `provider, asin text?`, `priority smallint`, `scheduled_at T`, `started_at, completed_at, retry_after T?`, `lease_generation bigint=0`, `rev`, `created_at, updated_at` |
| Operazione — costo | `budget_day date`, `reserved_tokens integer=0`, `actual_tokens, tokens_before, tokens_after integer?`, `cost_status text`, `provider_request_key, error_code text?`, `telemetry_at T?` |

Qualità e integrità delle valutazioni richiedono importi non negativi,
Score 0–100, importi assenti distinti da zero, durate coerenti con la
finestra ed evidenze anteriori o pari al limite di conoscenza. Il JSONB
delle evidenze registra per ciascuna classe minimo, periodo escluso,
copertura, lacune ed esito. Gli indici delle operazioni servono la coda
per priorità e data, il budget per fonte/giorno/stato, la riconciliazione
e le consultazioni per ASIN. I costi sono non negativi.

### Estensioni successive e future

| Classe e tabella | Colonne proposte | Integrità, indici e uso |
| --- | --- | --- |
| B — `provider_acquisitions` | `id`, `provider, provider_object_key, acquisition_key, data_class, license_policy_version, usage_status text`, `operation_id bigint?`, `asin text?`, `source_observed_at, retention_until, deleted_at T?`, `acquired_at T`, `source_reference, content_hash text?` | PK id, chiave acquisizione unica, FK operazione e prodotto. Indici fonte/tempo, ASIN/tempo e scadenze. Una scrittura per acquisizione pertinente, cancellazione e uso per fonte. |
| B — `market_observation_versions` | `id`, `asin, provider, metric, availability, quality text`, `acquisition_id bigint`, `observed_at, known_from T`, `known_until T?`, `price_cents, shipping_cents, total_cents integer?`, `revision_no integer=1` | PK id, FK acquisizione e prodotto. Unicità fonte/ASIN/metrica/osservazione/revisione, intervalli di conoscenza senza sovrapposizioni. Indici ASIN/tempo, acquisizione e revisione corrente. Scritture selettive per revisioni, conservazione per fonte. |
| C — `analysis_presentations` | `id`, `evaluation_id bigint`, `presentation_key, origin, public_mode, presentation_version text`, `shown_at T`, `advice_shown, target_shown, savings_shown bool` | PK id, FK valutazione e chiave evento unica. Indici valutazione/tempo e tempo. Scrittura per effettiva presentazione autorizzata. |
| C — `analysis_outcomes` | `id`, `evaluation_id bigint`, `presentation_id bigint?`, `anchor_at, computed_at T`, `observation_end_at, first_target_at T?`, `horizon_days smallint`, `assessment_version, outcome_status, evidence_quality, source_mode text`, `minimum_after_cents, additional_saving_cents integer?`, `drop_pct numeric(12,6)?`, `longest_opportunity_sec, total_opportunity_sec, valid_observation_sec, unavailable_sec, unknown_sec bigint?` | PK id, FK valutazione e presentazione coerenti. Un esito per unità osservata, orizzonte e versione, anche per valutazioni senza presentazione. Indici esito/orizzonte e valutazione/data. Scritture dopo maturazione delle finestre. |
| C — `product_statistics_daily` | `day date`, `asin, origin, metric_code, metric_version text`, `category_id, brand_id bigint?`, `count_value bigint=0`, `sum_value numeric?`, `updated_at` | PK giorno/ASIN/origine/metrica/versione. FK prodotto e classificazione. Indice ASIN/giorno e categoria/giorno se necessario. Scritture aggregate. |

La classe C richiede approvazione separata per raccolta e conservazione.
Sono accorpabili Top 5, riserve, pubblicati e nuove opportunità nelle
posizioni, rinnovi e versioni negli eventi, scartati nelle valutazioni.
Evitare copie sistematiche di JSON e dello storico Buy Box.

### Relazioni principali

```mermaid
erDiagram
    E_PRODUCTS ||--o{ E_VARIANTS : raggruppa
    E_PRODUCTS ||--o{ E_BUYBOX : storico
    E_PRODUCTS ||--o{ E_SNAPSHOTS : acquisizioni
    E_PRODUCTS ||--o| E_RAW_LATEST : originale
    E_PRODUCTS ||--o{ A_EVALUATIONS : valuta
    E_SNAPSHOTS o|--o{ A_EVALUATIONS : evidenza
    A_CATEGORIES o|--o{ A_CATEGORIES : eredita
    A_CATEGORIES ||--o{ A_CATEGORY_BRANDS : associa
    A_BRANDS ||--o{ A_CATEGORY_BRANDS : priorita
    A_EVALUATIONS ||--o{ A_OFFERS : apre
    A_OFFERS ||--o| A_POSITIONS : occupa
    A_CATEGORIES ||--o{ A_POSITIONS : contiene
    A_OFFERS o|--o{ A_EXCLUSIONS : esclude
    A_OFFERS o|--o{ A_EVENTS : registra
    A_SETTINGS ||--o{ A_EVENTS : versiona
    A_MEMBERS o|--o{ A_EVENTS : esegue
    A_OPERATIONS o|--o{ A_OPERATIONS : tentativo
    A_OPERATIONS o|--o{ A_NOTIFICATIONS : segnala
    A_OPERATIONS o|--o{ B_ACQUISITIONS : acquisisce
    B_ACQUISITIONS ||--o{ B_OBSERVATION_VERSIONS : origina
    A_EVALUATIONS ||--o{ C_PRESENTATIONS : mostra
    A_EVALUATIONS ||--o{ C_OUTCOMES : misura
    E_PRODUCTS ||--o{ C_DAILY_STATS : aggrega
```

## Ciclo e decisioni 2C.1–2C.3

```mermaid
flowchart TD
    V[Valutazione] -->|scartata| A[Archivio con motivo]
    V -->|idonea| O[Episodio e nuova opportunità]
    O --> P[Pubblicato]
    O --> R[Riserva approvata]
    O --> E[Esclusione]
    P --> T[Top 5 manuale facoltativa]
    P --> C[Controllo economico]
    R --> C
    C -->|valida| M[Mantenimento o rinnovo]
    C -->|incerta| S[Sospensione prudenziale]
    C -->|aumento o indisponibilità| F[Chiusura episodio]
    M --> D{Scadenza editoriale}
    D -->|riconferma| M
    D -->|tolleranza conclusa| X[Decadenza]
    S --> K{Riserva approvata e verificata}
    F --> K
    X --> K
    K -->|idonea| P
    K -->|nessuna| L[Posto libero]
    E -->|ripresentazione ammessa o riabilitazione| V
```

### 2C.1 — Episodio commerciale continuo

L'episodio prosegue durante prezzi invariati o progressivamente decrescenti
con disponibilità e continuità dimostrabili. Il primo aumento, anche di un
centesimo, oppure l'indisponibilità chiude l'episodio e sospende l'offerta.
Una lacuna sospende prudenzialmente la posizione senza attestare continuità.
Ogni nuovo episodio deve soddisfare nuovamente i requisiti economici.

Il minimo precedente si calcola nella finestra pertinente escludendo tutto
l'episodio corrente, incluse le sue fasce di prezzo, e conservando le
occorrenze passate separate. Un ritorno al minimo precedente da solo non
costituisce un nuovo record. L'ordine delle classi dimostrabili è assoluto,
365, 180 e 90 giorni. Un minimo assoluto aggregato da solo può essere
insufficiente a ricostruire il precedente minimo. Servono storico
completo per la classe assegnata, stato al cutoff quando disponibile,
paginazione con chiave temporale stabile e rilevamento dei troncamenti,
compresi limiti di risposta DB. Distinguere intervalli validi, indisponibili
e sconosciuti. Restano inclusive le soglie cumulative 7/45/63 giorni
su 90, con calcolo senza arrotondamenti preventivi, e rimangono valide
formule economiche, Q25, media minima per categoria e regole DD-001–005.

| Regola del 3% | Riferimento | Risultato |
| --- | --- | --- |
| Ammissione | Precedente minimo dimostrabile della classe | Idoneità economica, insieme agli altri criteri |
| Rinnovo | Prezzo di pubblicazione, poi prezzo registrato all'ultimo rinnovo | Rinnovo se ancora idoneo. Ribassi inferiori al 3% lasciano il riferimento invariato. |
| Ripresentazione | Prezzo dell'offerta esclusa | Nuova candidatura solo dopo ulteriore ribasso e nuova idoneità |

Per ciascun confronto usare la Buy Box corrente dell'ASIN esatto, spedizione
inclusa, e centesimi interi con capacità aritmetica adeguata al confronto
`100 × corrente ≤ 97 × riferimento`. Il prezzo dell'ultimo controllo è
distinto anche dai prezzi di pubblicazione e rinnovo.

### 2C.2 — Validità economica, scadenze e ferie

| Regola iniziale approvata | Europe/Rome |
| --- | --- |
| Controlli ordinari | Ogni 60 minuti |
| Validità economica massima diurna | 90 minuti |
| Ultimo ciclo serale | 23:00–23:59 |
| Pausa automatica Vetrine | Dalle 00:00 alle 06:00 escluse |
| Ricontrollo prioritario dei pubblicati | 06:00–07:00 |
| Termine massimo deroga | Alle 07:00 nascondere le offerte non riconfermate |

Deroga consentita solo dopo verifica positiva nell'ultimo ciclo serale. Le scadenze
note, l'indisponibilità, l'invalidità accertata e i problemi di identità
prevalgono. Nascondere in lettura, anche senza scritture automatiche, e
limitare la cache pubblica ai confini di validità. In fascia notturna
mantenere l'avviso «I prezzi potrebbero essere cambiati. Verifica l'offerta
su Amazon.» fino al completamento delle verifiche pertinenti. La Top 5
usa la stessa verifica economica della posizione pubblicata.

Le scadenze editoriali iniziali sono 72 ore per pubblicati e riserve, con
24 ore di tolleranza, e 24 ore senza tolleranza per Top 5 e nuove opportunità.
In tolleranza visibilità e promozione richiedono validità economica e,
per la riserva, verifica completa. In ferie congelare il solo orologio
editoriale, inclusa la Top 5. Memorizzare le relative scadenze come secondi
sull'orologio al netto del tempo sospeso e calcolare gli istanti civili in
lettura. I controlli economici e le sostituzioni ammesse proseguono.
La scadenza Top 5 è autonoma e il rinnovo in categoria non la prolunga.
Gestire pianificazione e cambio d'ora nel calendario Europe/Rome, con
scadenze in ore effettive e chiavi univoche per ciclo.

### 2C.3 — Posizioni e diversificazione

Sette categorie, cinque posizioni per ciascuna delle tre sezioni, fino a
35 per sezione e 105 in tutto. Ogni ASIN può occupare al massimo una
posizione tra tutte le sezioni, mediante unicità di posizione per offerta
e unicità di episodio aperto per ASIN. Chiudere l'episodio e rimuovere
la posizione nella stessa transazione.

Tra i pubblicati massimo cinque per categoria, due dello stesso marchio
per categoria e una sola variante per famiglia. Nei gruppi diversificati
preferire due prodotti al massimo per sottocategoria, con deroga editoriale
e con Smartphone esclusa dalla preferenza. Riserve e nuove opportunità
possono includere varianti differenti della stessa famiglia e non hanno
una quota specifica per marchio. Ricontrollare tutti i limiti pubblici a
ogni promozione o sostituzione. La Top 5 riusa solo pubblicati con record
assoluto, 365 o 180 giorni, ha composizione manuale ed esce con la
pubblicazione. Se priva di offerte valide, la sezione è nascosta.

## Conservazione (2C.4)

| Dato | Ipotesi da simulare |
| --- | --- |
| Catalogo | Durata dell'utilità commerciale |
| Storico Buy Box | Intera storia disponibile entro spazio e licenza |
| JSON Keepa | Ultima versione disponibile |
| Valutazioni scartate | 12 mesi |
| Episodi commerciali e decisioni editoriali | 36 mesi |
| Log tecnici ordinari | 30 giorni |
| Anomalie tecniche | 90 giorni |
| Contabilità consumi | 24 mesi |
| Cache scadute | Eliminazione entro 7 giorni dalla scadenza |
| Archivio statistico futuro | Da dimensionare |

Ipotesi subordinate alla simulazione 2D, a sicurezza, privacy e condizioni
delle fonti, che prevalgono. Nessuna cancellazione o nuova raccolta
autorizzata. Separare metadati commerciali, sorgenti, normalizzazioni, output
AFFARIO e decisioni. ASIN e marketplace identificano il bene commerciale.
Per V1 annotare fonte, acquisizione, revisione e dati dipendenti. Con più
fonti mantenere riferimenti verificabili a tutte le acquisizioni usate e
valutare una tabella ponte se la molteplicità e la cancellazione la richiedono.

In caso di cessazione Keepa applicare le condizioni riportate nella Product
Bible, inclusi blocco delle acquisizioni, cessazione dell'uso corrente e
rimozione delle sorgenti entro 60 giorni secondo le eccezioni documentate.
Mappare anche cache, catalogo derivato, esportazioni, backup e risultati.
Ritirare le offerte senza evidenze utilizzabili. Valutare singolarmente
i diritti sui derivati e l'effetto delle FK a cascata esistenti. Separare
futuri dati Amazon Creators API e relativi diritti prima di conservarli
o usarli per analisi storiche o predittive.

## Ricerca, amministrazione e anomalie (2C.5–2C.7)

| Ricerca | Iniziale proposta | A regime sperimentale |
| --- | --- | --- |
| Generale Keepa | 80% | 60% |
| Domanda aggregata degli utenti AFFARIO | 0% | 25% |
| Marchi e sottocategorie mirati | 20% | 15% |

La quota della domanda riguarda gli ASIN maggiormente analizzati dagli
utenti AFFARIO. Attendere contatori disponibili, autorizzati e
rappresentativi. Le ipotesi precedenti sulla popolarità generale restano
storiche. Attivi controllati con la cadenza prevista, interessanti
ricontrollati selettivamente entro il budget e archiviati aggiornati alla
successiva acquisizione spontanea.

La configurazione è relazionale per soglie, categorie e anagrafiche,
con JSONB validato per dettagli variabili e differenze di audit. Le
sottocategorie ereditano la soglia salvo personalizzazione. Soglie iniziali
di 300 € per Smartphone, Casa & Elettrodomestici e Smart TV & Home Cinema,
di 50 € per le altre quattro categorie, applicate alla media Buy Box
valida a 90 giorni. Modifiche, ripristini e valori effettivi hanno una
versione. Il 3%, le soglie 7/45/63, gli algoritmi, l'identità ASIN e il tetto del 20%
sono protetti.

| Modifica | Decorrenza |
| --- | --- |
| Disattivazione categoria o marchio, esclusione ASIN o famiglia, avvio ferie | Immediata |
| Aumento soglia | Rivalutazione immediata usando prioritariamente i dati già disponibili. Sospensione se l'idoneità non è confermabile. |
| Riduzione soglia | Dalla ricerca successiva |
| Priorità marchi e frequenze | Dal ciclo successivo |
| Nuove durate editoriali | Dalla successiva assegnazione o rinnovo |

Anteprima dell'impatto per modifiche rilevanti e registro con motivazioni
e configurazione applicata. Escludere per offerta, ASIN o famiglia certa
senza coinvolgere la ricerca libera. Le esclusioni di ASIN e famiglia
restano attive fino a riabilitazione manuale.

Soglie sperimentali con conferma supplementare per ribasso **superiore al
30%** sul minimo precedente o spedizione **superiore al 10%** del
totale. Scostamento media/mediana da calibrare, prodotti potenzialmente
professionali da verificare. Famiglia incerta, ASIN discordante e
redirect segnalato bloccano la pubblicazione. Flag redirect sconosciuto
richiede verifica editoriale. Storico insufficiente blocca la classe
interessata. Nessun massimale generale. Conservare il controllo
sull'immagine, la dicitura indicativa quando applicabile e il link
generato dall'ASIN esatto con `affario-21`.

## Flusso operativo, budget e atomicità

```mermaid
flowchart LR
    Q[Richiesta o ciclo autorizzato] --> R{Dati esistenti sufficienti}
    R -->|sì| N[Normalizzazione e verifica coerenza]
    R -->|no| B[Prenotazione budget]
    B --> F[Richiesta al fornitore]
    F --> C[Contabilità e persistenza sorgente]
    C --> N
    N --> V[Valutazione economica]
    V --> A[Archivio di valutazioni]
    V -->|idonea| E[Decisione editoriale transazionale]
    E --> P[Proiezione pubblica]
    E --> Q
```

Tetto aggregato Keepa del 20%. Riferimenti per 2D di 20 token/minuto,
28.800 token/giorno teorici, massimo teorico Vetrine 5.760 e riserva
operativa 120. Prima le richieste interattive, poi i pubblicati, gli
eventuali alert autorizzati, le riserve necessarie alle sostituzioni,
le altre riserve, la ricerca di opportunità, i prodotti interessanti e
infine le acquisizioni statistiche supplementari autorizzate.

Un movimento per richiesta fisica, anche manuale. Un raggruppamento
non riconta le richieste figlie. In transazione breve, verificare saldo
attendibile, riserva, priorità e budget giornaliero dedotti costi effettivi,
prenotazioni aperte e accantonamenti incerti. Rivalutare al momento
dell'invio. Dopo risposta sostituire la prenotazione con il costo effettivo
se noto. Conservare l'accantonamento prudenziale nei timeout o in
assenza di telemetria attendibile. Una variazione di saldo può includere
refill e altri consumi. Riconciliare senza duplicare il costo, limitare
o sospendere le operazioni quando l'incertezza persiste. Attribuire i
movimenti a un giorno di budget e mantenere visibili quelli ancora
pendenti al cambio giorno.

Il lease coordina i processi lunghi. Generazione monotona verificata
al completamento, versioni attese dell'offerta e della posizione, chiave
idempotente e controllo di configurazione proteggono dalle risposte
tardive. Le chiamate di rete avvengono fuori transazione. Una RPC breve
blocca con ordine deterministico le entità coinvolte, verifica versioni,
scadenze, idoneità e composizione pubblica, ritira il pubblicato e la
relativa Top 5, promuove la riserva valida e registra l'evento in modo
atomico. Usare un blocco comune al perimetro del vincolo di famiglia
anche per operazioni concorrenti in categorie diverse. Se nessuna riserva
è valida, lasciare il posto libero. Recuperare un'interruzione da
operazioni e valutazioni già registrate prima di decidere un nuovo
tentativo fisico.

Il centro notifiche raggruppa ricorrenze e segnala riconferme, nuovi minimi
assoluti, categorie vuote, riserve insufficienti, errori persistenti,
identità incerta e budget insufficiente. Distinguere presa in carico e
risoluzione. La verifica manuale dell'offerta è distinta dalla visita alla
scheda Amazon. Il pannello mostra saldo, budget, costi per attività e
categoria e costo medio per opportunità idonea.

## Sicurezza e privacy

Il [consolidamento 2E.1](VETRINE_SICUREZZA.md) definisce i requisiti e
la matrice per tutte le dodici tabelle V1. La separazione delle identità
database per amministrazione, worker e lettura pubblica è approvata.
La fattibilità va verificata in 2F. Owner, grant, RPC e proiezione
saranno approvati con lo schema fisico in 2G.

Schema amministrativo privato, RLS e concessioni esplicite a ruoli e
funzioni, sequenze comprese. Funzioni privilegiate con contesto di
risoluzione controllato e autorizzazione lato server. `service_role`
solo server-side, con controllo di autorizzazione prima dell'uso.
Supabase Auth, amministratore unico, MFA tramite Authenticator, sessioni
con scadenza e conferme supplementari per azioni delicate. Nessuna
iscrizione pubblica amministrativa. Redattore e Osservatore sono futuri
profili con privilegi limitati secondo il Piano Vetrine.

La homepage carica una proiezione server-side con soli campi consentiti,
senza chiamate Keepa per le Vetrine. Processi editoriali separati dalla
ricerca, dagli alert e dalle metriche pilot. Registri amministrativi,
tecnici e statistici separati. Limitare timestamp precisi e aggregati
rari per il rischio di reidentificazione. Restano aperti i gate
`price_history` e relativa sequenza, default ACL `supabase_admin`,
cascate, ripristino e completezza dei risultati DB.

## Predisposizione statistica futura

Conservare il calcolo dell'epoca distinto dal consiglio effettivamente
mostrato. Registrare separatamente tempo osservato, acquisizione,
valutazione, decisione e presentazione. Usare il limite di conoscenza e
le revisioni note all'epoca per prevenire look-ahead bias. Classificare
a parte gli storici recuperati successivamente. Deduplicare richieste,
osservazioni, valutazioni e presentazioni sulle rispettive chiavi,
preservando rilevazioni distinte nel tempo e l'origine delle analisi.

Per tutti gli intervalli Score, misurare a 7/15/30/60/90 giorni minimo,
raggiungimento, tempo e durata, inclusi periodi consecutivi di almeno
1/6/24 ore con evidenza sufficiente. Distinguere esito negativo, target
non applicabile, indisponibilità, dati insufficienti e finestra immatura.
Mantenere precisione temporale della fonte. Conservare importi e
percentuali per le classi sperimentali di ribasso della Visione Futura.
Confrontare indicatori per consiglio e a pari peso per ASIN, distinguendo
origini, selezionati e scartati, popolarità, stagionalità e finestre
sovrapposte. Le prospettive predittive iniziali sono a 7/15/30 giorni.

Niente nomi, email, IP, query originali o identificativi di utente o
sessione nell'archivio statistico. Conservazione e granularità restano
da autorizzare. Le misurazioni future non cambiano automaticamente gli
algoritmi pubblici.

## Roadmap e decisione 2C.8

| Fase | Contenuto e dipendenze |
| --- | --- |
| 2D.1 | [Dimensionamento economico consolidato](VETRINE_DIMENSIONAMENTO.md), con esito favorevole in simulazione e abbonamenti attuali mantenuti. Costi e conservazione da validare operativamente. |
| 2E.1 | [Sicurezza e autorizzazioni consolidate](VETRINE_SICUREZZA.md). Chiusura dei gate ACL legacy e `supabase_admin` prima delle nuove strutture. |
| **2F — Prossima** | Revisione critica complessiva dell'architettura Vetrine, inclusi fattibilità tecnica, economia, identità, vincoli, concorrenza e condizioni delle fonti. |
| 2G | Approvazione definitiva dello schema fisico. |
| 2H | Implementazione incrementale autorizzata, collaudo e pubblicazione separata. |

Restano aperte la dimostrazione di completezza degli storici, la
sostenibilità delle 105 posizioni e i costi Keepa e Supabase, la
cancellazione selettiva, RLS e privilegi, l'atomicità delle sostituzioni,
l'identificazione affidabile delle famiglie, la privacy statistica,
le durate e le granularità definitive.

Sequenza tecnica proposta dopo approvazione. Prima configurazioni, accessi
e valutazioni su dati archiviati. Poi episodi, posizioni e verifiche
transazionali. Quindi budget, motore e area amministrativa. Infine
pianificatore, proiezione pubblica e collaudo su più cicli. A ogni passo
verificare invarianti e isolamento dalla ricerca ordinaria. Prevedere
disattivazione separata di scritture, pianificatore e visualizzazione,
con ripristino della homepage precedente senza perdita automatica
delle evidenze autorizzate.
