# AFFARIO · Quando conviene acquistare?

29 dicembre 2026 · Nota di indirizzo per la progettazione futura

> «Gli affari non si trovano… si aspettano!»

AFFARIO nasce per aiutare chi ha in mente un prodotto a capire se conviene comprarlo oggi. Se conviene aspettare, vogliamo indicare quanto si potrebbe risparmiare e, quando le evidenze lo consentiranno, stimare quanto tempo potrebbe servire. Le vetrine aiutano a scoprire opportunità e a tornare sul sito. La ricerca libera e il consiglio sulla variante esatta rimangono centrali.

## Dal consiglio di oggi alla previsione

1. **Conviene oggi?** Conservare il confronto con lo storico della Buy Box dello stesso ASIN, l’Affario Score, il consiglio, il prezzo obiettivo e il Risparmio Potenziale quando calcolabili.
2. **Quanto è probabile che convenga aspettare?** Stimare la probabilità di trovare quel prodotto al prezzo obiettivo o meno entro 7, 15 e 30 giorni. Distinguere il punteggio di convenienza attuale dalla probabilità futura. Se i dati sono insufficienti, omettere la stima.
3. **Quanto potrei aspettare?** Studiare i tempi di attesa e la durata delle offerte. Preferire intervalli realistici alle date puntuali. Un eventuale avviso «Avvisami quando conviene acquistare» richiederà l’attivazione separata degli alert.
4. **Quali occasioni potrebbero arrivare?** Esaminare frequenza, durata e intervalli delle promozioni, stagionalità, minimi ricorrenti, ciclo di vita, marchio e categoria. Valutare se questi segnali permettono di anticipare i ribassi di uno o più giorni.

## Prima misura interna di affidabilità

Alla progettazione del database delle vetrine, valutare come conservare una traccia anonima dei consigli senza identificare il visitatore. Prevedere la possibilità di distinguere le ricerche ordinarie dai prodotti preselezionati per le vetrine.

- Al momento del consiglio, conservare ASIN esatto, istante, prezzo comprensivo di spedizione, disponibilità, qualità dello storico, Score, verdetto, prezzo obiettivo, risparmio stimato e versione delle regole. In futuro aggiungere le probabilità indicate per ciascun orizzonte.
- Tenere separati i prezzi successivamente osservati. Confrontarli con l’obiettivo originale, senza ricalcolarlo a posteriori. Misurare il primo raggiungimento, la durata dell’opportunità, il miglior prezzo successivo e lo scarto in euro e in percentuale.
- Valutare entrambi i consigli. Quando AFFARIO suggerisce di aspettare, verificare quanto si sarebbe potuto risparmiare e per quanto tempo. Quando suggerisce di comprare, misurare se un’attesa avrebbe offerto un vantaggio significativo. Distinguere il risparmio osservabile da quello effettivamente ottenuto da chi acquista.
- Separare obiettivo mancato, prezzo indisponibile e osservazione incompleta. Controllare il peso delle rilevazioni ripetute sullo stesso ASIN. Riportare numerosità e risultati per categoria, periodo e qualità dello storico.
- Prima di pubblicare un indice di affidabilità, verificare su periodi successivi e campioni rappresentativi se le probabilità stimate corrispondono alle frequenze osservate. Documentare metodo, limiti e margine di errore.

La prova esplorativa 1C.2F ha rilevato 60 obiettivi raggiunti su 121 casi con osservazione successiva completa a 30 giorni. Il campione comprende offerte preselezionate e finestre sovrapposte. Il 49,6% descrive quel campione e non permette di prevedere l’esito di una singola ricerca.

## Prospettiva B2B

Valutare in futuro un servizio per commercianti e rivenditori che anticipi possibili promozioni e movimenti di prezzo. Misurare l’anticipo utile, i falsi allarmi e l’errore economico prima di proporre il servizio.

## Integrazione con la direzione dati approvata

Nella futura progettazione concettuale distinguere dati economici
normalizzati, originali dei fornitori, decisioni economiche AFFARIO,
decisioni editoriali, aggregati e modelli. Il riuso potrà includere
informazioni economiche già acquisite sui prodotti scartati, con
provenienza e versione dell'algoritmo tracciabili e conservazione e
cancellazione selettive. Le condizioni di Keepa e di eventuali altri
fornitori vanno applicate separatamente secondo la
[Product Bible](PRODUCT_BIBLE.md).

La predisposizione multifornitore mantiene aperta la futura integrazione
Amazon Creators API dopo verifica delle capacità e dei termini applicabili.
La disponibilità di dati Amazon non autorizza il loro uso storico o
predittivo. Qualunque nuova raccolta e l'implementazione predittiva
richiedono autorizzazione separata.

## Misurazione e archivio statistico — Fase 2B.16

### 2B.15.3 — Archivio statistico anonimo

Predisporre un archivio delle valutazioni economiche AFFARIO, distinguendo
ricerche spontanee degli utenti, ricerche automatiche delle vetrine,
monitoraggio dei prodotti interessanti e futuri alert autorizzati.
Conservare le informazioni economiche disponibili al momento del
consiglio, la copertura storica, la versione dell'algoritmo e l'esito
elaborato. Distinguere il consiglio calcolato da quello effettivamente
mostrato e le osservazioni note all'epoca dai recuperi retrospettivi.

Escludere nome, email, indirizzo IP, identificativi personali o di
sessione e testo originale delle ricerche. Verificare in seguito privacy
e rischio di reidentificazione. L'archivio è separato dai registri degli
amministratori autenticati. Nessuna nuova raccolta è autorizzata.

### 2B.15.4 — Misurazione retrospettiva

Misurare tutte le fasce Score vigenti della DD-002 a **7, 15, 30, 60 e
90 giorni**. I nomi brevi della decisione statistica sono «Ottimo prezzo»
(80–100), «Buon prezzo» (65–79), «Nella media» (50–64) e «Conviene
aspettare» (0–49). Le diciture pubbliche restano quelle di DD-002.
Le finestre più lunghe ampliano la misurazione interna. Gli orizzonti di probabilità 7, 15 e 30 giorni
descritti sopra restano la direzione predittiva iniziale.

Quando applicabile, rilevare raggiungimento dell'obiettivo e tempo
necessario, minimo successivo, evoluzione del prezzo, ulteriore risparmio
possibile, durata delle opportunità e indisponibilità. Distinguere
obiettivo raggiunto, non raggiunto e dati insufficienti. L'assenza di
osservazioni non costituisce automaticamente un errore di previsione.
I risultati non modificano automaticamente gli algoritmi.

### 2B.15.5 — Classificazione sperimentale dei ribassi

| Ribasso successivo a un consiglio di acquisto | Classe sperimentale |
| --- | --- |
| Inferiore al 3% | Consiglio confermato |
| Dal 3% a meno del 5% | Miglioramento marginale |
| Dal 5% a meno del 10% | Opportunità significativa |
| Dal 10% | Opportunità molto significativa |

Conservare percentuali e importi per ricalibrazioni future. Conteggiare
qualsiasi ribasso osservato e, separatamente, quelli di almeno 1, 6 e
24 ore consecutive. Assegnare una soglia di durata soltanto quando
lo storico la dimostra.
Le classi servono alla statistica interna e lasciano invariati soglie
editoriali e algoritmi pubblici.

### 2B.15.6 — Doppia misurazione

Calcolare affidabilità ponderata per numero di consigli e affidabilità
a pari peso per prodotto. Prevedere contatori aggregati per ASIN e
aggregazioni per marchio e categoria. Evitare duplicazioni di valutazioni
economiche equivalenti preservando la distinzione temporale necessaria
per attribuire gli esiti. Controllare le distorsioni da popolarità,
finestre sovrapposte, acquisizioni automatiche, campioni preselezionati
e uso di informazioni future rispetto alla data del consiglio.

## Evoluzioni Vetrine approvate dal titolare

Queste decisioni orientano le fasi future. Implementazione e nuove raccolte
dati richiederanno autorizzazione separata.

### Apprendimento editoriale progressivo

AFFARIO dovrà apprendere i criteri del titolare dalle decisioni editoriali
quotidiane. Prevedere la conservazione del contesto, delle approvazioni,
delle esclusioni, delle alternative disponibili e delle eventuali motivazioni.
L'obiettivo è passare dalla selezione manuale a quella assistita e poi a quella
autonoma, mantenendo il controllo generale del titolare.

### Continuità operativa autonoma

AFFARIO dovrà poter alimentare le Vetrine durante le assenze del titolare,
comprese le ferie, con una modalità controllabile, reversibile e completamente
tracciabile. L'automazione commerciale dipenderà da fonti affidabili, comprese
le future API Amazon, e richiederà le verifiche di prezzo, disponibilità,
ASIN esatto e convenienza. La modalità ferie V1 resta invariata.

### Alert V2 per categoria

Estendere gli alert per prodotto alle nuove offerte pubblicate nelle categorie
Vetrine selezionate dall'utente. Prevedere notifiche immediate o riepilogative,
preferenze gestibili, deduplicazione e controllo della validità prima
dell'invio. Riutilizzare gli eventi di pubblicazione delle Vetrine ed evitare
richieste Keepa supplementari per iscritto. La V1 resta FULL con ALERT OFF.

## Punto di ripresa

Il [disegno tecnico del database](VETRINE_DATABASE_DESIGN.md) predispone
l'archivio delle presentazioni, gli esiti retrospettivi e i contatori
aggregati. Nella Fase 2D valutare riuso e conservazione dei dati disponibili
e dimensionare lo spazio necessario. La quota di domanda AFFARIO resta
inizialmente a zero in attesa di contatori autorizzati e rappresentativi.

La visione è condivisa. Soglie, schema, raccolta dati, modelli previsionali e pubblicazione delle stime richiedono decisioni successive. Restano invariati FULL con ALERT OFF, budget Keepa e regole economiche vigenti.
