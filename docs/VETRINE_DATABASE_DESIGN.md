# Vetrine AFFARIO — Schema fisico definitivo V1

## Approvazione 2G.2

Fase 2G conclusa a livello progettuale sulla baseline `master`
`b24a7017dee1721b69f1d57237a10c40ca1f780b`. Il GO CON CONDIZIONI della 2F
e il disegno 2G.1 confluiscono nell’alternativa A approvata con **16 nuove
tabelle**. Alle dodici strutture A, incluso il centro notifiche, si
aggiungono `showcase_identities`, `showcase_evidence_chunks`,
`showcase_evaluation_evidence` e `showcase_admin_sessions`.

La priorità è lanciare Vetrine affidabili, anche con posti vuoti. Valgono
[DD-001–005 e A8](PRODUCT_BIBLE.md), le [regole editoriali](VETRINE_AFFARIO.md)
e **FULL con ALERT OFF**. Il prossimo passo è **2H.1 — Verifiche tecniche
pre-implementazione e chiusura dei gate di sicurezza**.

### Veridicità dell’offerta

Pubblicazione, promozione e riconferma richiedono ASIN e variante esatti,
disponibilità verificata, Buy Box coerente con il prezzo mostrato,
convenienza storica dimostrabile e controllo editoriale del collegamento
Amazon. Il confronto verifica stessa variante, marketplace e base di
prezzo, con spedizione considerata. Una discrepanza tra Amazon e Keepa
sospende card, CTA e Top 5. Si registra l’esito datato negli eventi e si
apre una segnalazione. Solo una nuova verifica positiva consente la
ripubblicazione. Il prezzo in vetrina deriva dalla Buy Box verificata.
Ogni offerta non più valida viene ritirata. La homepage legge la sola
proiezione server-side.

## 1. Prova economica

**Acquisizione coerente.** Il lookup ordinario legge separatamente catalogo, ultimo snapshot, raw e storico. Lo storico può essere sovrascritto per `(asin, keepa_time)`. Per le Vetrine, ogni acquisizione ammissibile deve identificare ASIN richiesto e restituito, dominio richiesto e restituito, metrica, valuta, intervallo coperto, tempi di osservazione e acquisizione, eventuali limiti della fonte e revisione del normalizzatore. Le scritture che alimentano la prova devono rendere visibili insieme dati e revisione di acquisizione, con aggiornamento atomico per ASIN e protezione contro scritture fuori ordine. Questo contratto si applica anche ai refresh interattivi riusati dalle Vetrine. Fino alla verifica del contratto, un dato legacy può servire alla discovery. Per diventare prova deve essere riconciliato con un’acquisizione coerente che ne attesti anche il marketplace e la copertura. [Lookup corrente](../services/affarioProductLookup.ts) · [Persistenza Keepa](../services/keepaPersistence.ts)

**Lettura completa.** Una lettura DB server-side in snapshot transazionale coerente acquisisce il punto immediatamente precedente al cutoff e percorre la finestra con cursore stretto su `keepa_time`, PK esistente per ASIN. Legge pagine limitate, verifica ordine e unicità, confronta il totale con un conteggio nello stesso snapshot e termina solo dopo una pagina vuota. Una pagina corta, il limite 5.001 del lookup o un minimo aggregato del fornitore non attestano completezza. Se il runtime non consente di mantenere lo stesso snapshot tra pagine, il collaudo deve validare un percorso equivalente prima del riuso. Prima dell’applicazione si confronta anche la revisione di acquisizione. Se è cambiata, si rilegge senza riusare pagine di revisioni diverse.

**Copertura ed episodio.** La prova usa intervalli semichiusi fino all’istante di riferimento della valutazione. Lo stato precedente al cutoff vale quando appartiene a un tratto di copertura attestato. Prezzo valido, indisponibilità esplicita e tratto sconosciuto sono tre stati distinti. Silenzio della serie, dati parziali, valori discordanti o perdita del contesto di un punto non diventano continuità per interpolazione. L’inizio dell’episodio si ricostruisce a ritroso lungo la sequenza continua, disponibile e a prezzo invariato o in discesa, anche oltre il cutoff della classe quando serve a chiarirne il confine. Aumento di un centesimo o indisponibilità chiudono l’episodio. Una lacuna sospende l’offerta fino a quando il confine e la continuità siano dimostrabili. Il primo rilevamento editoriale non può diventare arbitrariamente l’inizio dell’episodio.

| Classe | Confronto richiesto |
| --- | --- |
| Assoluto | Dall’inizio dello storico qualificato dalla fonte. Serve evidenza che l’acquisizione includa l’inizio pertinente. La prima riga conservata nel DB da sola non basta. |
| 365 giorni | Dai 365 giorni effettivi precedenti l’istante della valutazione. |
| 180 giorni | Stesso contratto, su 180 giorni effettivi. |
| 90 giorni | Stesso contratto, su 90 giorni effettivi. |

Per ogni classe il minimo si calcola sul tratto comparabile **prima dell’intero episodio corrente**. Il tratto deve essere coperto, senza lacune che possano nascondere un minimo, e contenere almeno un prezzo precedente valido. I periodi di indisponibilità dimostrata non entrano nel minimo. L’intero episodio escluso deve essere identificabile. Una classe priva di prova o che non supera `100 × corrente ≤ 97 × minimo_precedente` lascia il posto alla successiva. Se nessuna supera, il prodotto esce dalla selezione Vetrine. Il filtro separato dei **63 giorni cumulativi validi su 90** non dimostra il record. Restano invariate le soglie inclusive 7/45/63, la media valida a 90 giorni con soglie iniziali 300/50 €, il Q25 ponderato e l’arrotondamento a 5 € successivo al calcolo, le fasce Score e le regole del risparmio. [DD-001–005](PRODUCT_BIBLE.md) · [Episodio e record](VETRINE_DATABASE_DESIGN.md)

**Evidenza conservata.** La valutazione conserva un manifesto con cutoff di conoscenza, acquisizione, revisione, prezzi e flag correnti, versione eseguibile degli algoritmi, parametri effettivi, esito di ciascuna classe esaminata, intervallo escluso e riferimenti alle porzioni immutabili. Ogni porzione contiene punti normalizzati e confini necessari a ricostruire gli intervalli, compresi stati di indisponibilità e lacune, prezzi e spedizione quando utilizzati, e prova di copertura della fonte. Si conservano i testimoni del confine dell’episodio, le porzioni usate per il minimo precedente e gli input dei 90 giorni usati per media, copertura, Score e Q25. Classi respinte per insufficienza conservano il motivo e il confine o la lacuna che lo dimostra. Per un confronto effettivamente calcolato si conserva il suo input riproducibile, anche quando il 3% non è raggiunto.

Le porzioni hanno confini stabili, con ritagli espliciti nel manifesto, e si riusano tra classi e valutazioni equivalenti. Un digest accelera deduplica e controllo d’integrità. I dati immutabili rimangono leggibili dopo correzioni dello storico. L’acquisizione successiva può produrre una nuova prova, senza modificare quella precedente. Il replay parte dal manifesto e dalle porzioni, indipendentemente da raw e storico correnti. Per uno scarto preliminare si conserva il fatto determinante, per esempio mercato discordante o media sotto soglia, senza calcolare né archiviare confronti di record inutilizzati. Questa è la porzione indispensabile di B. Il versionamento generalizzato di ogni punto dello storico e il registro multifornitore delle acquisizioni restano differiti.

## 2. Identità e atomicità editoriale

**Identità.** La chiave commerciale è `(amazon-it, asin)`, indipendente dal fornitore. In V1 l’acquisizione Keepa deve attestare dominio Italia `8`, corrispondenza esatta dell’ASIN e valuta EUR per i prezzi. Una FK composta verso `products(asin, amazon_domain)`, con unicità di supporto e vincolo di dominio nella struttura Vetrine, protegge il collegamento al catalogo attuale. Le letture a supporto della prova verificano anche dominio del payload e appartenenza di snapshot e storico all’acquisizione. `provider`, versione di licenza e riferimenti di acquisizione restano distinti dalla chiave commerciale. Un futuro fornitore potrà descrivere la stessa identità con provenienza e condizioni proprie. La fusione delle osservazioni richiederà verifica di equivalenza di metrica, spedizione, disponibilità e copertura. [Client Keepa](../services/keepaClient.ts) · [Catalogo esistente](../supabase/migrations/20260820000000_create_keepa_storage.sql)

L’approvazione registra attore, valutazione verificata e **revisione commerciale**. La revisione identifica titolo/modello e variante, marchio canonico, famiglia e categoria, immagine approvata e relativa dicitura, stato del redirect e destinazione Amazon. Se la fonte può sostituire l’immagine mantenendo lo stesso URL, la verifica deve identificare una versione stabile dell’asset oppure sospenderne l’uso in pubblicazione. Il link è generato server-side da marketplace e ASIN approvati con `affario-21`. Redirect segnalato o destinazione discordante sospendono posizione e Top 5. Con flag sconosciuto serve una verifica editoriale esplicita di quell’identità e destinazione. L’ASIN di arrivo di un redirect può seguire il proprio flusso di candidatura.

`parent_asin` è un indizio per l’assegnazione della famiglia. Fusioni e scissioni richiedono un’anteprima di posizioni, duplicati ed esclusioni coinvolte. Al commit si invalidano le approvazioni interessate e si sospendono le pubblicazioni finché le nuove identità siano verificate. In fusione si propagano le esclusioni attive alla famiglia risultante. In scissione si mantengono sulle famiglie discendenti interessate finché un amministratore le riesamina. Un cambio di catalogo su attributi commerciali o un redirect rilevato da un refresh condiviso deve essere rilevabile dalla proiezione anche prima del successivo ciclo editoriale.

**Transazioni.** Per il volume V1 si serializzano le mutazioni editoriali sul singleton `showcase_settings`. L’ordine è membership e sessione se pertinenti, singleton, identità commerciali ordinate, offerte ordinate, posizioni ordinate, quindi audit e notifiche. Le routine che cambiano identità, configurazione, esclusioni o posizioni rispettano lo stesso ordine. Il ledger Keepa ha una transazione propria. Né la lettura lunga né la rete avvengono sotto il blocco editoriale.

- **Capienza.** Le posizioni appartengono a sette radici identificate, tre sezioni e slot `1–5`. Unicità di slot, ASIN/marketplace e offerta. La RPC ricontrolla quote configurate e capienze effettive. Una riduzione incompatibile richiede anteprima e rientro atomico approvato. Le sottocategorie classificano e possono limitare, senza aggiungere posti.
- **Marchio e famiglia.** Si verifica sotto il blocco comune il massimo di due pubblicati per marchio/categoria. Un indice univoco parziale globale sulla famiglia dei pubblicati copre anche categorie diverse. La preferenza di massimo due per sottocategoria nelle categorie diversificate ammette deroga motivata, esclusa Smartphone.
- **Validità e Top 5.** Vincoli di forma, FK composte e controllo differito al commit impediscono posizioni su episodi chiusi o appartenenti a identità incoerenti. Il rango Top 5 è unico `1–5`, riservato a pubblicati con record assoluto/365/180 e scadenza propria. Ritiro e rimozione Top 5 sono atomici. Una sostituzione promuove esclusivamente una riserva approvata e verificata di nuovo con tutti i requisiti. Se la verifica manca, il ritiro avviene subito e il posto resta libero in attesa di una promozione valida. Le nuove candidature possono scalzare soltanto altre opportunità.
- **Risposte tardive.** La RPC confronta generazione della lease, revisione della sorgente, versioni di configurazione, identità, episodio e posizione attese, e ordine delle osservazioni. Una risposta superata può chiudere contabilmente il proprio tentativo. Per applicare una valutazione serve una nuova decisione sullo stato corrente. L’idempotenza vale anche per riconferma multipla, rinnovo e retry del commit. Il 3% per rinnovo usa l’ultimo riferimento editoriale e quello per ripresentazione il prezzo escluso, separatamente dal 3% del record. [Ciclo editoriale](VETRINE_AFFARIO.md)

## 3. Budget Keepa

**150 candidati nuovi distinti per giorno Europe/Rome**, inizialmente con discovery 80% generale, 0% domanda AFFARIO, 20% mirata. Il tetto Vetrine comprende verifiche manuali, discovery e invii automatici. Si applica `min(5.760, 20% del refill teorico del giorno civile)` arrotondato per difetto, con 5.520 token nel giorno di 23 ore al refill documentato e limite di 5.760 nel giorno di 25 ore. Il saldo deve lasciare almeno **120 token** dopo il costo prudenziale e gli impegni compatibili con quella rilevazione di saldo. La pausa automatica **00:00–06:00** vale anche per sostituzioni. Un esito tardivo può essere contabilizzato durante la pausa.

I 35 pubblicati vengono distribuiti lungo ogni ora, a partire dalla fascia 06:00–07:00. Alle 06:00 hanno precedenza sulla discovery. I cicli di riserve e discovery delle 06/12/18 alimentano code distribuite, con Best Sellers separato dai picchi e nessuna chiamata aggiuntiva per Top 5. Si adottano inizialmente tranche automatiche fino a **5 ASIN e 20 token prudenziali**, controllate prima dell’invio. Il dispatcher usa il coordinamento condiviso con i refresh interattivi, riusa risultati sufficientemente freschi e completi e cede capacità alle richieste utente. Poi seguono pubblicati, riserve per sostituzioni, altre riserve, discovery e prodotti interessanti, con gli alert fuori esecuzione. Saldo inattendibile, pressione interattiva o budget insufficiente differiscono il lavoro. Le offerte scadono secondo le regole ordinarie.

| Momento | Regola contabile |
| --- | --- |
| Prenotazione | Sotto blocco comune Keepa, creare un tentativo con ID locale e costo massimo stimato. Sottrarre spesa certa, prenotazioni aperte e accantonamenti pertinenti. Una prenotazione scaduta può essere liberata solo se il tentativo non è stato autorizzato all’invio. |
| Autorizzazione all’invio | Rivalutare priorità, saldo, pausa, lease e budget. Registrare prima della rete il passaggio irrevocabile a `sending`, l’ID di invio e il giorno Europe/Rome di dispatch. Una prenotazione presa il giorno prima viene riammessa sul nuovo giorno. Un invio automatico a cavallo della mezzanotte è prevenuto anche al confine del dispatcher. |
| Risposta certa | Aggiornare una sola riga per invio, sostituendo l’accantonamento con il costo attribuibile. Una richiesta batch conta una volta. Eventuali righe figlie, azioni editoriali e valutazioni non aggiungono costi. |
| Timeout o crash ambiguo | Conservare il costo prudenziale. Il recupero legge prima l’invio e i risultati persistiti. Un segnale di saldo aggregato non attribuisce da solo un costo al singolo tentativo. Vietare retry automatici dello stesso invio e disabilitare retry HTTP impliciti. Un nuovo invio distinto richiede esito chiarito oppure autorizzazione esplicita dopo verifica operativa, con nuova prenotazione. |
| Cambio giorno | La spesa rimane sul giorno di dispatch. L’incerto dei giorni precedenti pesa sul saldo finché può influenzarlo e sulla nuova capacità di ammissione finché non viene riconciliato o chiuso prudenzialmente al massimo, una volta sola. Conservare il blocco di replay indipendentemente dalla chiusura contabile. Una risposta tardiva aggiorna il giorno originario con una rettifica idempotente. |

La simulazione 2F dà **4.597 token** all’avvio a 4 token per ricontrollo e **4.897** nel picco Best Sellers. A pieno regime, stress a 5 e Best Sellers concentrato danno **6.337**. Il picco simultaneo di **1.220 token** supera già il saldo teorico utilizzabile di 1.080 al netto della riserva. Prima di aumentare verso 350 candidati servono prove su costi di storico e refresh, capacità serale e delle 06:00, contesa interattiva e riconciliazione. [Dimensionamento 2D](VETRINE_DIMENSIONAMENTO.md)

## 4. Schema fisico approvato

Tutte le nuove tabelle sono in `showcase_private`. Convenzioni della tabella seguente: `id` è `bigint` identity, `T` è `timestamptz`, `rev` è `bigint` monotono, `?` indica campo opzionale. Importi in `integer` centesimi, somme ponderate e confronto del 3% in tipi a capacità adeguata. Stati testuali con valori ammessi. FK `RESTRICT` sulle evidenze e sugli oggetti di dominio, salvo le eccezioni esplicite sotto. Indicizzare le FK usate in join o cancellazioni se la PK o un altro indice non le copre.

**Accessi nella tabella.** `A` amministrazione, `W` worker, `P` proiezione pubblica server-side, `M` manutenzione controllata. Le lettere indicano capacità tramite RPC, anche quando una funzione produce solo una parte delle colonne. I login applicativi hanno `EXECUTE` sulle firme assegnate e zero DML diretto.

| Tabella e finalità | Campi e tipi principali | PK, FK, vincoli e indici | Accesso, retention e dimensione indicativa |
| --- | --- | --- | --- |
| `showcase_categories` · tassonomia e quote | `id, code/name text, root_slot smallint?, parent_id bigint?, enabled bool, display_order smallint, min_avg90_cents/initial_min_avg90_cents integer?, published_limit/reserve_limit/opportunity_limit smallint?, prefer_diversification bool?, rev` | PK `id`, `code` unico, FK `parent_id` indicizzata. Radici uniche `1–7`, due livelli, soglia alla radice, ereditarietà e quote effettive `0–5`. | A gestisce, W legge, P nome/ordine pubblici. Vita della configurazione, disattivazione se referenziata. Decine di righe, <0,2 MB. |
| `showcase_brands` · marchio canonico | `id, code/name/normalized_name text, aliases text[], enabled bool, rev` | PK `id`, codice e nome normalizzato unici. Alias normalizzati e senza collisioni, validati nella transazione di configurazione. | A gestisce, W legge, P solo eventuale nome approvato. Vita della configurazione. Centinaia di righe, <0,5 MB. |
| `showcase_category_brands` · priorità discovery | `category_id/brand_id bigint, priority text, enabled bool, rev` | PK composta, FK alle anagrafiche, indice inverso per marchio, priorità alta/normale/ridotta. | A gestisce, W legge. Vita della configurazione. Centinaia di righe, <0,5 MB. |
| `showcase_settings` · configurazione globale e orologi | `id smallint, config_version rev, publication_state/worker_state text, editorial_durations_sec integer`, colonne tipizzate per sezione, `grace_sec/refresh_sec/day_validity_sec integer, review_times time[], timezone text, vacation_started_at T?, paused_total_sec bigint` | PK singleton `1`, timezone `Europe/Rome`, intervalli e orari ammessi. Parametri economici protetti e limite budget definiti una sola volta nella regola eseguibile. | A legge/modifica campi ammessi, W legge, P esiti derivati. Una riga, versioni storiche negli eventi. |
| **`showcase_identities`** · identità e revisione corrente | `id, marketplace/asin text, amazon_domain smallint, family_key uuid?, family_status/redirect_status text, brand_id/category_id/subcategory_id bigint?, commercial_rev rev, identity_payload jsonb, source_provider/acquisition_key text, source_observed_at T, updated_at T` | PK `id`, unico marketplace/ASIN, FK composta al catalogo, FK classificazioni. Indici famiglia e fonte; famiglia certa obbligatoria per approvare. Payload tipizzato e limitato a variante, modello, immagine, dicitura e destinazione. Chiave famiglia assegnata editorialmente e tracciata negli eventi. | A verifica/riclassifica, W aggiorna con controlli, P legge campi approvati. Vita commerciale e dipendenze; circa 0,7–2 KiB/identità. |
| `showcase_evaluations` · calcolo e manifesto | `id, identity_id bigint, commercial_rev rev, acquisition_key/provider/license_version text, snapshot_id bigint?, origin/evaluation_key text, observed_at/acquired_at/knowledge_cutoff_at/evaluated_at/valid_until T`, centesimi per componenti e totale, media/minimo/target/risparmio e soglia, `score smallint?, advice_code/result/record_class text?, reason_codes/anomalies text[], coverage_seconds bigint[]`, `rules_version/algorithm_version text, config_version bigint, manifest jsonb` | PK `id`, chiave valutazione unica, FK identità, classificazioni storiche e snapshot diagnostico opzionale con `SET NULL`. Corrispondenza identità/acquisizione con evidenze. Manifesto contiene ordinamento, copertura, identità effettiva e valori applicati. Indici identità/tempo, esito/scadenza, snapshot. | W inserisce, A legge, P soli valori validati, M scadenze. Append-only. Scarti 7 giorni, idonei non usati 30 giorni entro cap, decisioni editoriali 36 mesi e riferimenti attivi protetti. Circa 2 KiB/riga come ipotesi da misurare, porzioni escluse. |
| **`showcase_evidence_chunks`** · input economici riutilizzabili | `id, identity_id bigint, provider/metric/license_version/encoding_version text, segment_start/segment_end T, digest bytea, point_count integer, evidence bytea, created_at T` | PK `id`, FK identità, unicità di deduplica per identità/fonte/metrica/intervallo/versione/digest con verifica dei byte. Payload decodificabile e validato. Indici fonte e identità/intervallo. | W inserisce via validazione, A può leggere per replay, M purge. Immutabile mentre referenziata. Stima iniziale 10–30 byte compressi per punto più overhead, da misurare anche per serie dense. |
| **`showcase_evaluation_evidence`** · manifesto con integrità referenziale | `evaluation_id/chunk_id bigint, ordinal integer, use_code text, clip_start/clip_end T` | PK `(evaluation_id, ordinal)`, FK a valutazione e porzione, indice inverso su `chunk_id`. Identità e fonte coerenti, ritagli e completezza del manifesto validati al commit. Cancellazione dei link con la valutazione, mai a cascata verso la porzione. | W inserisce atomicamente con la valutazione, A legge per replay, M purge. Retention della valutazione. Circa 0,1–0,2 KiB/link con indici. |
| `showcase_offers` · episodio | `id, identity_id bigint, opening_evaluation_id/latest_evaluation_id bigint, started_at/last_checked_at T, status text, closed_at T?, close_reason text?, rev` | PK `id`, FK identità e valutazioni coerenti, unico episodio aperto per identità, indici identità/tempo e stato. Prezzo e validità derivati dall’ultima valutazione applicata. Chiusura e ritiro nello stesso commit. | A/W transizioni permesse, P solo pubblicati idonei. 36 mesi per episodi con decisione editoriale, altrimenti fino a 30 giorni. Circa 0,5–1 KiB/episodio. |
| `showcase_positions` · slot e Top 5 | `id, offer_id/identity_id/root_category_id/brand_id bigint, family_key uuid?, section text, slot smallint, assigned_at T, editorial_deadline/grace_deadline bigint?, approval_evaluation_id bigint?, approved_commercial_rev rev?, approved_by uuid?, publication_price_cents/renewal_price_cents integer?, renewed_at T?, override_reason text?, top_rank smallint?, top_deadline bigint?, rev` | PK `id`, FK composte coerenti e FK approvazione/membro; unici offerta, identità, radice/sezione/slot, rango Top e famiglia dei pubblicati. Indici categoria/marchio/sezione e scadenze. Scadenze editoriali in secondi sull’orologio al netto delle ferie. | A e W con transizioni distinte, P proiezione. Solo stato corrente, max 105 righe, <0,3 MB. Archivio nei relativi eventi. |
| `showcase_exclusions` · esclusioni e riabilitazioni | `id, scope text, identity_id/offer_id bigint?, family_key uuid?, excluded_price_cents integer?, reason_code text, actor_id uuid, effective_at T, ended_at T?, rev` | PK `id`, FK a identità/offerta/membro ove applicabili, chiavi e prezzo obbligatori secondo ambito, unici parziali per esclusioni aperte. Chiave famiglia stabile verificata dalla RPC di riclassificazione. | A gestisce, W legge, P solo effetto derivato. Attive fino a riesame secondo l’ambito, concluse 36 mesi. Circa 0,5–1 KiB/riga. |
| `showcase_events` · audit e configurazione storica | `id, event_key/event_type/actor_type/entity_type/entity_key text, actor_id uuid?, evaluation_id/offer_id/category_id bigint?, previous_state/new_state jsonb?, reason_code text?, config_version bigint?, occurred_at T` | PK `id`, chiave evento unica, FK contestuali, indici tempo, contesto/tempo e valutazione. Audit append-only, payload ammesso per evento, riferimento stabile minimalista per entità eliminabili. Redazione per fonte tramite manutenzione supervisionata. | A legge, A/W generano eventi soltanto nelle RPC relative. 36 mesi per decisioni e audit amministrativo, 90 giorni per anomalie tecniche, log ordinari 30. Circa 0,5–1,5 KiB/evento. |
| `showcase_operations` · coda, invii e costi | `id, kind/logical_key/operation_type/trigger_type/status/cost_status/provider text, attempt_no smallint?, provider_request_key text?, dispatch_id uuid?, identity_id/offer_id/category_id bigint?, priority smallint, scheduled_at/reservation_until/dispatched_at/completed_at/telemetry_at T?, budget_day date?, reserved_tokens/actual_tokens/accounted_tokens integer?, lease_generation bigint, rev, error_code text?, rollup_counts jsonb?` | PK `id`, chiavi parziali per operazione tentativo e invio, un solo tentativo aperto per operazione, identificativo provider unico se realmente disponibile. Indici coda, giorno/fonte, riconciliazione, ASIN. Tipi riga per lavoro, tentativo e riepilogo, con vincoli condizionali. Primitiva di dispatch e rettifica idempotenti. | W accoda/contabilizza, A consulta e richiede verifiche vincolate. Dettaglio ordinario 30 giorni, anomalie 90, riepiloghi contabili 24 mesi. Incerti e chiavi anti-replay protetti fino alla chiusura e alla scadenza del relativo orizzonte di retry. Circa 0,55 KiB/invio ordinario come obiettivo, da misurare. |
| `showcase_notifications` · stato del centro notifiche | `id, deduplication_key/type/severity text, category_id/identity_id/offer_id/operation_id bigint?, first_seen_at/last_seen_at T, occurrences integer, acknowledged_at/resolved_at T?, acknowledged_by/resolved_by uuid?, rev` | PK `id`, FK contestuali indicizzate; per operazione temporanea `SET NULL` e contesto minimo persistito. Una chiave aperta per anomalia, indice gravità e data sulle aperte. | A presa in carico/risoluzione, W rileva e deduplica. Aperte finché pertinenti, risolte 90 giorni. Circa 0,5–1 KiB/segnalazione. |
| `showcase_members` · autorizzazione amministrativa | `user_id uuid, role text, enabled bool, rev, created_at/updated_at T` | PK `user_id`, FK `auth.users`, unico admin attivo per indice parziale. Redattore e Osservatore inattivi in V1. | A tramite procedura vincolata; verifica server nelle mutazioni. Vita account, disattivazione prima di rimozione. Poche righe. |
| **`showcase_admin_sessions`** · sessioni e conferme monouso | `id uuid, kind text, auth_session_id uuid, user_id uuid, parent_session_id uuid?, member_rev bigint, issued_at/last_seen_at/expires_at T, revoked_at/consumed_at T?, action_code/resource_key text?, expected_rev bigint?, mfa_verified_at T?` | PK `id`, FK membro e sessione padre, unicità sessione applicativa per `auth_session_id`, indici membro/scadenza. Conferma legata a sessione, azione, risorsa e versione, consumata nella stessa transazione dell’azione. | Solo flusso A autenticato. Sessioni e conferme fino a 7 giorni dopo chiusura/scadenza, audit essenziale separato. Poche righe per sessione e azione sensibile. |

**Riuso fisico.** `products`, `product_variants`, `buybox_price_history`, `keepa_snapshots` e `keepa_raw_latest` mantengono le proprie finalità e chiavi. Gli adeguamenti mirati da approvare sono l’unicità di supporto sul catalogo e il confine transazionale con revisione dell’acquisizione. `keepa_runtime_state`, `distributed_leases` e `abuse_rate_limits` restano le primitive operative, con grant limitati alle funzioni necessarie. La cache query è un ingresso per candidati. Le metriche pilot restano aggregate. `keepa_history_points`, `price_history` e le tabelle alert restano fuori dalle relazioni Vetrine. Differiti cache condivisa, tabelle statistiche, versionamento generalizzato multifornitore e servizi ulteriori di coda, autenticazione e logging. [Modello 2C](VETRINE_DATABASE_DESIGN.md)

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

## Conservazione — ipotesi storiche 2C.4

Per le durate operative approvate in 2G e le soglie di spazio vale il
[dimensionamento consolidato](VETRINE_DIMENSIONAMENTO.md#parametri-iniziali-approvati-in-2g).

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

| Ricerca | Avvio 2G | Ipotesi post-lancio |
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
La fattibilità delle identità distinte e del pooling è un gate 2H.1.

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

## Roadmap e gate

La 2F ha dato GO CON CONDIZIONI. La 2G ha chiuso le decisioni progettuali.
La **2H.1 — Verifiche tecniche pre-implementazione e chiusura dei gate di
sicurezza** deve chiudere realmente i gate legacy e `supabase_admin`,
provare isolamento, pooling, ACL effettive e fattibilità Auth sul piano
in uso. Prima delle migration sono richieste prove in ambiente separato
di acquisizione coerente, replay, concorrenza, dimensione della prova
e cancellazione selettiva. Seguono implementazione autorizzata, collaudo
e decisione separata di pubblicazione. Vedere [Sicurezza](VETRINE_SICUREZZA.md)
e [Dimensionamento](VETRINE_DIMENSIONAMENTO.md).
