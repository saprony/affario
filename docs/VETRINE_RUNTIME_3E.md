# Vetrine · Preparazione operativa 3E.1

AFFARIO-TEST è il solo ambiente autorizzato per il collaudo operativo. La proiezione reale, il worker, lo scheduler e Cron restano OFF. La suite SQL usa una transazione con rollback e una funzione temporanea di anteprima per verificare la selezione pubblica. Il trasporto HTTP è predisposto ma il blocco del codice impedisce anche la lettura della chiave Keepa.

## Runtime e Preview

- Usare esclusivamente il runtime Next.js Node.js e Supavisor in modalità transazione con `prepare: false`, timeout brevi e CA Supabase verificata. Separare i login `showcase_admin`, `showcase_worker` e `showcase_reader`. Le credenziali rimangono lato server.
- Le migration runtime installano le RPC senza riferimenti ai ponti storici dei test. In Test la transazione di collaudo inizializza `showcase_runtime_boundary` e ripristina lo stato al rollback. Il connettore verifica progetto e ruolo.
- L'attuale pannello e l'attuale homepage Test mantengono il blocco su Vercel. Una futura Preview va autorizzata esplicitamente, protetta, vincolata al progetto Test e configurata con credenziali distinte a durata limitata. Verificare che un dominio Production, un ref discordante o variabili incomplete chiudano ogni accesso. Verificare MFA, revoca, ruoli e pooling nel runtime effettivo prima di concedere accesso al titolare.
- Le ricerche discovery prenotano dieci token prima del dispatch. La chiave comprende il termine normalizzato e la data di Roma. Il dispatcher ricontrolla la precedenza interattiva sotto lo stesso blocco PostgreSQL del ledger. Un timeout resta a costo incerto e la stessa richiesta non parte di nuovo.
- La precedenza in locale usa `AFFARIO_TEST_SHOWCASE_PRIORITY=1`, `AFFARIO_TEST_SHOWCASE_WORKER_DATABASE_URL` e `AFFARIO_TEST_SHOWCASE_WORKER_CA`. Con l'interruttore spento, la ricerca ordinaria conserva il comportamento precedente. Con l'interruttore acceso, l'HTTP Keepa reale è bloccato. Il collaudo usa il requester ordinario con risposte controllate e lease condivisi in PostgreSQL.
- Le attestazioni di copertura sono legate a chiave di acquisizione, ASIN, marketplace e intervallo osservato. Uno storico privo di attestazione viene rifiutato. Una finestra bounded può provare un record periodico, mentre l'assoluto richiede un inizio di disponibilità attestato. Prima della prova reale occorre confermare quali attestazioni può produrre il canale di acquisizione per ciascun lotto.
- Il runner di prova si ferma nella fascia 00:00–06:00 Europe/Rome. Il ricontrollo riusa l'orologio editoriale, le scadenze economiche e la modalità ferie esistenti. Nessuna route del worker o automazione è stata attivata.

### Preview da autorizzare separatamente

Usare un progetto o un ambiente Preview dedicato, con ref AFFARIO-TEST `lwaehxhjrdvpqousunnf` e autorizzazioni distinte per amministrazione, worker e lettura. Limitare a Preview i gruppi `AFFARIO_TEST_ADMIN_*`, `AFFARIO_TEST_SHOWCASE_HOME`, `AFFARIO_TEST_SHOWCASE_READER_DATABASE_URL`, `AFFARIO_TEST_SHOWCASE_READER_CA` e le tre variabili della precedenza elencate sopra. Le chiavi e le password rimangono in variabili server-side. L'origine amministrativa dovrà coincidere con il singolo URL HTTPS Preview autorizzato.

Prima del deploy va autorizzata un'eccezione stretta ai blocchi Vercel attuali per il solo progetto e dominio Preview, con hostname, origine e ref Test verificati lato server e protezione applicativa MFA `aal2`. Usare Vercel Authentication con Standard Protection come protezione perimetrale e provare esplicitamente che URL esterni, credenziali ordinarie, origine discordante e sessioni revocate falliscano. Standard Protection è disponibile su tutti i piani. Password Protection sul piano Pro prevede un costo aggiuntivo, quindi non è un prerequisito. Nessuna opzione a pagamento è stata attivata. [Documentazione Vercel](https://vercel.com/docs/deployment-protection)

## Prima prova reale 3E.2

1. Autorizzare una prova manuale nel solo ambiente isolato. Verificare telemetria Keepa, disponibilità e precedenza delle richieste interattive. Tenere worker, scheduler e proiezione reale spenti.
2. Partire da una ricerca per categoria e al massimo due acquisizioni esatte per ciascuna delle sette categorie. La stima iniziale è 112 token, pari a sette ricerche da dieci e quattordici prodotti da tre. Contabilizzare il costo effettivo, fermarsi prima di intaccare la riserva di 120 token o superare il tetto del 20%. I 150 candidati sono un limite giornaliero, non un obiettivo di riempimento.
3. Il titolare accede con MFA, verifica su Amazon Italia ASIN, variante, disponibilità e totale comprensivo di spedizione. Approva solo le offerte con evidenza riproducibile e miglioramento ammissibile.
4. Verificare le selezioni nella proiezione isolata, la homepage e la destinazione server-side senza seguire link affiliati durante il collaudo.
5. Ricontrollare prezzo e disponibilità. Verificare ritiro e rimozione Top 5, rivalidare i ribassi e sostituire solo con riserve approvate e ancora valide. Una posizione può restare vuota.
