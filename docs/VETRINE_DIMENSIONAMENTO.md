# Vetrine AFFARIO — Dimensionamento economico (Fase 2D.1)

Consolidamento documentale delle simulazioni del titolare sulla baseline
`master` a `10c0678f4f3f671d51a5097e584518ace61c0f4d`. Il
[piano Vetrine](VETRINE_AFFARIO.md) e il [disegno tecnico](VETRINE_DATABASE_DESIGN.md)
restano i riferimenti per le decisioni già approvate.

## Keepa

Canone documentato di 49 €/mese + IVA. Il refill di 20 token/minuto dà
una capacità teorica di 28.800 token/giorno (1.200 token/ora). Il saldo
massimo è 1.200 token e i token inutilizzati scadono dopo 60 minuti.
Il tetto aggregato Vetrine è il 20% della capacità teorica, pari a 5.760
token/giorno. La riserva operativa di 120 token riguarda il saldo. Le
richieste interattive hanno precedenza.

Il costo documentato di Product è 1 token base + 2 per la Buy Box,
con supplemento di refresh di 0 oppure 1 token.

| Voce a piena capacità | Calcolo giornaliero | Ricontrollo a 3 token | Ricontrollo a 4 token |
| --- | ---: | ---: | ---: |
| Pubblicati | 35 × 18 | 1.890 | 2.520 |
| Riserve | 35 × 3 | 315 | 420 |
| Opportunità (cadenza ipotetica) | 35 × 3 | 315 | 420 |
| Nuovi candidati | 350 × 3 | 1.050 | 1.050 |
| Ricerca e discovery | 210 Deals + 77 Product Finder + 50 Best Sellers | 337 | 337 |
| Accantonamento prudenziale | 450 | 450 | 450 |
| **Totale a budget** | | **4.357** | **5.197** |

Il modello usa 840 ricontrolli al giorno e 1.837 token per le altre
voci. I 450 token accantonati rientrano nel totale a budget come
margine prudenziale per costi accessori e incerti. I due scenari
lasciano rispettivamente 1.403 e 563 token sotto il tetto.

- **Picco giornaliero Best Sellers, ricontrollo a 4 token.** Concentrando
  le sette richieste settimanali in un giorno, la voce sale da 50 a 350.
  Il totale arriva a **5.497**, con 263 token di margine.
- **Stress ipotetico a 5 token per ricontrollo.** Con discovery media,
  840 × 5 + 1.837 = **6.037**, cioè 277 oltre il tetto. Il costo di 5
  token è un'ipotesi di stress.
- **Avvio proposto.** Con 150 nuovi candidati/giorno si risparmiano
  600 token rispetto a 350. A parità delle altre voci, il totale
  a 4 token per ricontrollo è 4.597 (4.897 nel giorno di picco
  Best Sellers). Incremento fino a 350 entro budget, subordinato
  alla misura del consumo effettivo e al rispetto del saldo e della
  riserva.

I totali giornalieri presuppongono che la spesa possa essere distribuita.
Una verifica dei 35 pubblicati a 4 token richiede 140 token e un giro
con riserve e opportunità aggiunge 280 token. Ricerca e traffico utente
possono concentrarsi nella stessa ora. Il refill orario è un flusso
teorico. La capacità di eseguire un batch dipende dal saldo disponibile
al momento dell'invio, al netto della riserva e degli impegni aperti.
Restano da misurare costi di refresh, storico completo e picchi orari.

## Crescita delle analisi utente

Per ogni scenario, **token/giorno complessivi = 5.197 + analisi
giornaliere × costo medio per analisi**. Le medie sperimentali A/B/C/D
sono fornite dal titolare e applicate uniformemente a ogni volume.

| Analisi/giorno | A (26,7) | B (11,7) | C (3,275) | D (1,08) |
| ---: | ---: | ---: | ---: | ---: |
| 10 | 5.464 | 5.314 | 5.229,75 | 5.207,8 |
| 100 | 7.867 | 6.367 | 5.524,5 | 5.305 |
| 500 | 18.547 | 11.047 | 6.834,5 | 5.737 |
| 1.000 | 31.897 | 16.897 | 8.472 | 6.277 |

A 1.000 analisi, A supera di 3.097 token la capacità teorica
giornaliera condivisa. Le frazioni rappresentano valori attesi da medie.
Il modello tiene fisso il carico Vetrine e include il traffico utente
solo attraverso il costo medio per analisi. Ricerche indipendenti e
altri consumi eventualmente esclusi da quella media richiedono un
conteggio separato. La tabella non stima la distribuzione oraria.

Archivio interno e cache possono ridurre le richieste a Keepa in base
alla copertura, alla freschezza dei dati e alla percentuale di richieste
servite localmente. Misurare questi fattori prima di applicare i costi
medi al traffico reale. Considerare la futura API Amazon solo come
possibile contributo, subordinato a disponibilità, accesso, quote e
condizioni d'uso. Il modello non presuppone accesso o quote garantiti.

## Supabase

Evidenze verificate direttamente da ChatGPT il 31 dicembre 2026,
riportate dal titolare: piano Free, database di 39.425.715 byte,
di cui 27.336.704 byte nelle tabelle pubbliche, 128 prodotti e 70.486
punti storici Buy Box. Il limite Free documentato è 500 MB. Il
riferimento Pro è 25 USD/mese con 8 GB di disco inclusi.

Stime illustrative con crescita lineare e accumulo integrale. Ogni
nuovo ASIN aggiunge 0,18 MiB. Si assumono 1.190 valutazioni al giorno
in tutti gli scenari, a 2 KiB ciascuna con indici inclusi, per
2,32421875 MiB/giorno. I due contributi sono trattati come additivi.

**Crescita in MiB/giorno** = nuovi ASIN/giorno × 0,18 + 1.190 × 2 / 1.024.
**Giorni a 400 MB** = (400.000.000 − 39.425.715) / crescita in byte/giorno.
Per la conversione si usano 1 MiB = 1.048.576 byte e 1 MB = 1.000.000 byte.

| Nuovi ASIN/giorno | Crescita (MiB/giorno) | Crescita (MB/giorno) | Giorni teorici a 400 MB |
| ---: | ---: | ---: | ---: |
| 20 | 5,92 | 6,21 | 58,0 |
| 50 | 11,32 | 11,87 | 30,4 |
| 100 | 20,32 | 21,31 | 16,9 |

I tempi partono dalla dimensione dell'intero database e usano i tassi
prima dell'arrotondamento. La stima tiene costanti i volumi, senza
modellare cancellazioni, variazioni nella densità dello storico o
altre scritture. Misurare dimensioni effettive per ASIN e valutazione,
indici e crescita complessiva con la conservazione approvata.

| Occupazione Free proposta | Spazio | Azione da valutare |
| ---: | ---: | --- |
| 50% | 250 MB | Misurare crescita e principali fonti di occupazione |
| 70% | 350 MB | Riesaminare ritmo di acquisizione e conservazione |
| 80% | 400 MB | Decidere come contenere la crescita e riesaminare la capacità |
| 90% | 450 MB | Dare priorità alla capacità residua e valutare una pausa delle acquisizioni differibili |

## Parametri iniziali approvati in 2G

Sono requisiti definitivi il tetto Keepa del **20%**, la riserva minima
di **120 token**, la priorità utente, la pausa automatica **00:00–06:00**
Europe/Rome e la protezione del database. Il disegno approvato attribuisce
una sola spesa per invio, sul giorno di dispatch, con prenotazione e
riconciliazione degli incerti. I 150 candidati nuovi al giorno, discovery
80/0/20, tranche fino a 5 ASIN e 20 token prudenziali, verifiche dei
pubblicati distribuite nell’ora e finestre 06/12/18 sono parametri di avvio.
La validità diurna massima di 90 minuti e la deroga serale fino alle 07:00
restano regole editoriali.

La simulazione 2G.1 assume circa **249,5 MB** totali, inclusi 39,4 MB
storici, 84,9 MB per 450 ASIN aggiuntivi con storico e indici, 17,1 MB
di valutazioni recenti, 60 MB di prove e audit, 18,6 MB di operazioni,
21,5 MB di riepiloghi e 8 MB di margine operativo. È una stima,
da verificare anche con heap, indici, TOAST e spazio di manutenzione.
Le durate iniziali sono 7 giorni per scarti, 30 per idonei non usati e
verifiche di sola freschezza superate, 36 mesi per decisioni editoriali
e prove, 30 giorni per log ordinari, 90 per anomalie e 24 mesi per
riepiloghi contabili. Proteggere le evidenze referenziate. Riesaminare
le serie inattive dopo 24 mesi per il patrimonio di valore e 90 giorni
per candidati senza riferimenti o interesse persistente. Le licenze
prevalgono. Backup cifrato giornaliero, sette copie, RPO 24 ore come
obiettivo e RTO da misurare.

A 250 MB misurare crescita e limitare l’ammissione di nuove serie.
A 350 MB ridurre persistenza differibile e applicare le rotazioni
approvate. A 400 MB fermare nuove serie e attività Vetrine differibili.
A 450 MB consentire solo scritture Vetrine essenziali, preservando
ritiri, ledger e tracce attive. Il lancio privilegia offerte vere e
dimostrabili, anche a capienza parziale. Le ottimizzazioni avanzate di
token, frequenze, spazio e statistiche sono post-lancio e basate su
misure operative. Ogni nuova raccolta statistica richiede autorizzazione
separata.

Fase 2G conclusa a livello progettuale. Prossimo passo **2H.1 — Verifiche
tecniche pre-implementazione e chiusura dei gate di sicurezza**.
**FULL con ALERT OFF**, Monitoring e Cron inattivi.
