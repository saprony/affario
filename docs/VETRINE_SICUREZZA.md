# Vetrine AFFARIO — Sicurezza e autorizzazioni (Fase 2E.1)

Consolidamento della progettazione 2E sulla baseline `master`
`a18db16f7491c3467b489fa1051618c121a604aa`. Restano vigenti le
[regole editoriali](VETRINE_AFFARIO.md), il [dimensionamento](VETRINE_DIMENSIONAMENTO.md),
la [visione futura](AFFARIO_VISIONE_FUTURA.md) e **FULL con ALERT OFF**.
Monitoring e Cron restano inattivi. Si mantengono gli abbonamenti attuali.

## Evidenze e prerequisiti

| Area | Riscontro nel repository | Evidenza remota già documentata |
| --- | --- | --- |
| RLS e ACL | Le migration proteggono catalogo Keepa, alert e tabelle operative con RLS e grant espliciti. | Per `price_alerts` sono documentati RLS attiva senza FORCE, nessuna policy, revoca ai ruoli client e CRUD a `service_role`. |
| RPC | Rate limiter, lease, runtime Keepa e lettura batch snapshot usano RPC `SECURITY INVOKER` con grant per firma. | Allineamento delle migration delle lease e accesso alla RPC snapshot limitato a `postgres` e `service_role`. |
| Legacy | Il servizio `priceHistory` contiene letture e inserimento su `price_history`. | Resta da verificare l'accesso effettivo alla tabella e a `price_history_id_seq`. |
| Default ACL | La remediation versionata riguarda il creator `postgres` nello schema `public`. | Remediation `postgres` verificata. I default di `supabase_admin` risultavano permissivi e il ruolo migration non poteva modificarli. |
| Route e concorrenza | Ricerca, analisi e operazioni alert pertinenti applicano quote Postgres. Monitoring ha autenticazione Bearer, interruttore e lease. | La documentazione riporta rate limiter e lease applicati, Monitoring e Cron inattivi. |

Le evidenze remote sono storiche. Prima di introdurre le nuove strutture
chiudere **entrambi i gate ACL**, legacy e `supabase_admin`. Inventariare
owner, ruoli ereditati, schemi esposti, RLS e permessi effettivi su
tabelle, sequenze e RPC per `PUBLIC`, `anon`, `authenticated` e
`service_role`. Preservare i permessi serviti dai chiamanti legacy
effettivi. Per `supabase_admin` usare un percorso autorizzato dal
fornitore. Verificare anche i privilegi predefiniti del creator effettivo
delle nuove strutture in ambiente separato. [Stato progetto](AFFARIO_PROJECT_STATE.md).

## Autenticazione e sessioni approvate

- **Un solo amministratore attivo in V1.** Supabase Auth con MFA TOTP
  tramite Authenticator, iscrizione controllata dal titolare e nessuna
  registrazione pubblica amministrativa. Il server associa l'UUID Auth a
  un membro inizialmente disabilitato. Attivazione dopo verifica
  dell'identità e iscrizione MFA. Vincolo di unicità dell'amministratore
  attivo.
- **Sessione.** Inattività massima di **30 minuti** e durata assoluta di
  **8 ore**. Il rinnovo del token non azzera la durata assoluta.
  Ogni azione protetta verifica sessione, livello `aal2` e membership
  attiva sul server. L'area admin usa cookie sicuri, risposte `no-store`,
  protezione CSRF e verifica dell'origine per le mutazioni.
- **Operazioni sensibili.** Verifica MFA effettuata da **non oltre
  10 minuti** e conferma monouso vincolata a sessione, azione, risorsa
  e versione. Il server ricalcola effetti e permessi prima di scrivere.
- **Revoca e recupero.** La disabilitazione del membro e l'invalidazione
  applicativa bloccano le azioni anche con JWT non scaduto. Revocare
  anche le sessioni Auth attraverso le funzioni disponibili. In caso di
  perdita del dispositivo, il titolare verifica l'identità fuori
  dall'app, sospende l'accesso, revoca sessioni e fattore precedente,
  quindi permette la riattivazione dopo iscrizione e verifica del nuovo
  fattore. Registrare l'esito senza codici o seed.
- **Abusi e dispositivi.** Limitare login e sfide MFA per client e account
  pseudonimizzati, con ritardi progressivi e risposte generiche. Verificare
  anche i limiti sulle superfici Auth raggiungibili direttamente.
  Prevedere QR da desktop e inserimento manuale della chiave su singolo
  dispositivo. Le stesse autorizzazioni valgono su desktop e smartphone.

## Autorizzazioni applicative

Redattore e Osservatore sono disabilitati nella V1. Per i ruoli futuri
valgono le autorizzazioni approvate nel [Piano Vetrine](VETRINE_AFFARIO.md),
senza accesso implicito ai consumi.

| Operazione | Amministratore V1 | Redattore futuro | Osservatore futuro | Controllo lato server |
| --- | --- | --- | --- | --- |
| Pubblicare, sostituire, rinnovare | Sì | Gestione editoriale | — | Approvazione, ASIN coerente, validità, quote, versioni e verifica completa della riserva da promuovere. Conferma per anomalie previste. |
| Riserve e Top 5 | Sì | Sì | — | Capienza, rango univoco, posizione pubblicata valida e scadenza autonoma Top 5. |
| Escludere o riabilitare un ASIN | Sì | Esclusioni di singoli prodotti | — | Ambito e motivazione espliciti, conferma supplementare per effetti rilevanti. |
| Escludere una famiglia | Sì | — | — | Anteprima dell'impatto e conferma sensibile. |
| Categorie, marchi e soglie | Sì | — | — | Valori ammessi, versione e anteprima dell'impatto per cambiamenti sensibili. |
| Modalità ferie | Sì | — | — | Conferma di avvio e fine, sospensione del solo orologio editoriale. |
| Verifiche manuali Keepa | Sì | — | — | ASIN da una risorsa ammessa, quota per attore, lease e prenotazione del costo. |
| Consultare consumi | Sì | — | — | Consultazione amministrativa con filtri limitati. |
| Consultare statistiche e candidature | Sì | Letture necessarie alla gestione editoriale | Sola lettura autorizzata | Accesso limitato alla proiezione prevista per il profilo. |
| Gestire autorizzazioni | Sì, con procedura controllata | — | — | MFA recente, conferma monouso, audit e unicità. |

Il server ricava l'attore dalla sessione e il ruolo dalla membership.
Valida i campi ammessi e ricontrolla permessi, stato e versioni nelle
transazioni sensibili. Ruoli, prezzi e approvazioni inviati dal browser
non costituiscono autorizzazione.

## Protezione delle sedici tabelle

**Requisiti approvati:** schema privato per tutte le sedici tabelle V1
e identità database separate per amministrazione, worker e lettura
pubblica. Fattibilità tecnica delle identità distinte da verificare in 2H.1.

Il disegno prevede schema escluso dalla Data API, RLS attiva, nessuna
policy client e nessun grant diretto a `PUBLIC`, `anon` e
`authenticated`, incluse le sequenze. Il ruolo generale `service_role`
non riceve grant sulle nuove tabelle o sulle RPC riservate. Poiché può
bypassare RLS, verificare anche ACL effettive e appartenenze ai ruoli.
Amministrazione e worker accedono tramite API server-side e funzioni
vincolate. Per le funzioni privilegiate prevedere owner dedicato,
riferimenti qualificati, `search_path` controllato ed `EXECUTE` per
firma. La matrice descrive capacità applicative applicate tramite RPC a firma specifica.

`S` = SELECT, `I` = INSERT, `U` = UPDATE, `D` = DELETE. Un trattino
indica assenza di accesso. La colonna pubblica riguarda solo la proiezione
server-side. Le cancellazioni autorizzate per manutenzione sono separate.

| Tabella | Proiezione pubblica | Amministrazione | Worker |
| --- | --- | --- | --- |
| `showcase_categories` | Nome e ordine ammessi | S I U | S |
| `showcase_brands` | Nome approvato, se mostrato | S I U | S |
| `showcase_category_brands` | — | S I U | S |
| `showcase_settings` | Esiti di visibilità derivati | S U su campi tipizzati | S |
| `showcase_evaluations` | — | S | S I idempotente |
| `showcase_offers` | Campi commerciali validati | S U tramite transizioni consentite | S I U tramite valutazione e ricontrollo |
| `showcase_positions` | Soli pubblicati e Top 5 validi | S I U D tramite transazioni editoriali | S I U D limitati a ritiri, sostituzioni e relativi effetti Top 5 |
| `showcase_exclusions` | — | S I U per esclusione e fine validità | S |
| `showcase_events` | — | S, I contestuale alla transazione | I contestuale alle transizioni |
| `showcase_operations` | — | S, accodamento manuale tramite comando dedicato | S I U per tentativi, budget e riconciliazione |
| `showcase_notifications` | — | S U per presa in carico e risoluzione | S I U per anomalie e deduplicazione |
| `showcase_members` | — | S I U tramite gestione vincolata | — |
| `showcase_identities` | Campi commerciali approvati | S U per verifica e riclassificazione | S I U per acquisizione coerente |
| `showcase_evidence_chunks` | — | S per replay | S I immutabile |
| `showcase_evaluation_evidence` | — | S per replay | S I atomico con la valutazione |
| `showcase_admin_sessions` | — | S I U tramite sessioni e conferme vincolate | — |

## Automazioni, budget e homepage

- Proteggere il futuro endpoint POST con credenziale dello scheduler
  Vetrine dedicata e interruttore disattivato per impostazione iniziale.
  Autenticare prima di produrre effetti e calcolare sul server gli ambiti
  ammessi. Le verifiche manuali usano l'identità amministrativa e
  condividono la contabilità con discovery e controlli automatici.
- Identificare operazioni logiche e tentativi fisici separatamente.
  Usare lease distribuite e verificare generazione e versioni al
  completamento. Risposte tardive possono riconciliare il proprio
  costo senza sovrascrivere una decisione nuova. Prima di ritentare,
  recuperare operazioni e risultati persistiti. Un timeout ambiguo
  conserva l'accantonamento fino a riconciliazione.
- Prenotare il costo prudenziale in transazione breve e rivalutare prima
  dell'invio. Il tetto aggregato è **20%** della capacità Keepa (5.760
  token/giorno alla capacità documentata), con riserva di saldo di
  **120 token** e priorità alle richieste interattive. Dedurre spesa,
  prenotazioni e costi incerti. Differire su saldo inattendibile.
  Applicare la pausa **00:00–06:00** a cicli e sostituzioni automatiche
  e gestire i cambi d'ora in `Europe/Rome`.
- Rendere la homepage da una proiezione server-side con soli campi
  consentiti e **zero chiamate Keepa per le Vetrine**. Verificare ASIN e
  marketplace coerenti, approvazione, disponibilità e validità economica
  in lettura. Applicare quote ed esclusioni nelle transazioni editoriali.
  La promozione richiede riserva approvata e ricontrollo completo.
  Ritirare la voce Top 5 insieme alla posizione pubblicata.
- La validità diurna è di 90 minuti. La deroga notturna richiede verifica
  positiva nell'ultimo ciclo serale, avviso previsto e ritiro alle
  **07:00** delle offerte non riconfermate. Scadenze note, indisponibilità,
  invalidità e problemi di identità prevalgono. Le ferie sospendono
  solo l'orologio editoriale. La proposta iniziale è una lettura senza
  cache condivisa. Un'eventuale cache deve scadere entro il primo
  confine economico o editoriale, invalidarsi su ritiro e impedire il
  riuso dopo scadenza.

## Privacy, provenienza e licenze

Separare dati personali, dati amministrativi, sorgenti Keepa, eventuali
fonti Amazon, elaborazioni AFFARIO e futuro archivio statistico.
Registrare fonte, marketplace, acquisizione, revisione e versione
delle regole. Nei log usare campi minimi e identificativi necessari.
Escludere credenziali, payload originali e query consumer dai registri
amministrativi. Per il futuro archivio, escludere dati personali e
identificativi di sessione e valutare reidentificazione tramite ASIN
rari, timestamp precisi e incroci tra serie. Nessuna nuova raccolta
statistica è autorizzata.

Mappare copie, cache, dipendenze FK, esportazioni, backup e risultati
per fonte. Progettare la cancellazione selettiva senza perdita
accidentale delle identità o delle decisioni editoriali conservabili.
In caso di cessazione Keepa, interrompere acquisizione e uso corrente,
ritirare le offerte senza evidenze utilizzabili e applicare ai dati
sorgente il termine documentato di 60 giorni e le eccezioni ammesse.
Verificare il perimetro anche al ripristino. La futura integrazione
delle API Amazon preserva la separazione multifornitore ed è
subordinata a disponibilità e condizioni d'uso. [Product Bible](PRODUCT_BIBLE.md).

## Backup e ripristino

**Backup logico giornaliero cifrato**, custodito fuori dal progetto
con accessi limitati e chiave separata, rotazione iniziale di **7 copie**
e checkpoint straordinari prima di migration, modifiche massive o
cancellazioni. **RPO obiettivo di 24 ore**, **RTO da misurare** con
prova di ripristino in ambiente isolato. Sul piano Free progettare
senza dipendere da backup automatici o ripristino puntuale.

Versionare schema e grant. Salvare configurazioni, decisioni editoriali
e audit essenziale, oltre ai dati conservabili per licenza e spazio.
Registrare data, versione, perimetro e integrità della copia. Tenere
segreti e seed MFA fuori dalle esportazioni editoriali. Nel ripristino
ricostruire schema e ACL, importare in ordine di dipendenza, riallineare
le sequenze e verificare provenienza, cancellazioni pregresse e identità
Auth prima di riabilitare scritture. Per cancellazioni accidentali,
recuperare le sole righe necessarie in isolamento e confrontarle con
lo stato corrente. Durante un'indisponibilità sospendere operazioni
e nascondere le offerte di cui non si può confermare la validità.
Rivalutare le offerte recuperate prima della pubblicazione. L'archivio
operativo serve al riuso dei dati e alla riduzione delle chiamate Keepa.
Le copie cifrate servono al recupero.

## Rischi e collaudo futuro

Le probabilità sono qualitative. Il collaudo è da eseguire in una fase
autorizzata, in ambiente separato con risposte provider simulate.

| Rischio | Gravità / probabilità | Conseguenza | Prevenzione e verifica | Termine |
| --- | --- | --- | --- | --- |
| ACL legacy o default inattesi | Alta / da accertare | Accessi impropri | Inventario e prove con ruoli reali su tabella, sequenza e RPC | Prima delle nuove strutture |
| Escalation o JWT revocato riusato | Critica / media | Controllo editoriale e spesa indebita | Test anonimo, autenticato ordinario, admin senza MFA, sessione scaduta o revocata, richieste alterate e azioni admin consentite | Prima dell'accesso admin |
| Perdita MFA | Alta / media | Pannello inaccessibile | Prova di recupero e revoca delle sessioni pregresse | Prima dell'accesso admin |
| Esposizione di scarti, raw o audit | Alta / media | Divulgazione e rischio contrattuale | Prove di accesso diretto per ruolo e ispezione della risposta pubblica | Prima del lancio |
| Credenziale errata, replay o spesa concorrente | Alta / media | Esecuzione o consumo impropri | Provare richieste non autorizzate, duplicati, timeout, contesa, pause e budget esaurito | Prima del worker |
| Offerta invalida o quota superata | Alta / media | Indicazione economica errata | Provare ASIN discordanti, riserve invalide, ritiri, ora limite, cache, quote e homepage senza traffico Keepa | Prima della homepage |
| Cascate o recupero incompleto | Alta / media | Perdita dati o riuso non consentito | Prova di cancellazione selettiva e ripristino isolato con ACL e worker disattivato | Prima del lancio |
| Crescita Free superiore alla stima | Alta / media | Spazio insufficiente | Applicare le soglie documentate e misurare la crescita effettiva | Piano minimo pre-lancio, affinamento successivo |
| Reidentificazione statistica | Alta / da stimare | Collegamento di eventi a persone | Revisione privacy di granularità e aggregati | Backlog, prima della raccolta statistica |

## Approvazione 2G e gate 2H.1

Le [sedici tabelle e le relazioni](VETRINE_DATABASE_DESIGN.md) sono
approvate in progettazione. Lo schema fisico è `showcase_private`.
I login distinti `showcase_admin`, `showcase_worker` e
`showcase_reader` hanno solo accesso alle firme RPC necessarie.
Owner di schema e funzioni sono NOLOGIN. Gli owner delle funzioni
ricevono solo i privilegi richiesti per dominio. Le funzioni privilegiate
usano riferimenti qualificati, search path fissato e revoca preventiva
di EXECUTE a PUBLIC. Manutenzione e purge hanno accesso controllato.
La proiezione pubblica è a sola lettura, con scadenza server e client,
rilettura nei ritorni di navigazione e rilettura aggregata DB ogni
60 secondi su pagina visibile come parametro iniziale. La homepage non
chiama Keepa.

**2H.1 — Verifiche tecniche pre-implementazione e chiusura dei gate di
sicurezza**. Restano aperti legacy `price_history` /
`price_history_id_seq` e default ACL di `supabase_admin`.
Accertare con i ruoli effettivi ACL, ownership, schema esposto, sequenze,
RPC, RLS e pooling sul piano in uso. Verificare anche provisioning,
revoca e recupero MFA. Prima della pubblicazione resta richiesto il
collaudo di isolamento, scadenze, dispatch e ripristino controllato.
