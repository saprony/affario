# AFFARIO - PRODUCT BIBLE

Versione: V1

---

# Mission

AFFARIO aiuta le persone a scegliere il momento giusto per acquistare.

Non confronta semplicemente i prezzi.
Analizza l'andamento storico e fornisce un consiglio oggettivo.

L'obiettivo è far risparmiare denaro agli utenti.

---

# Filosofia

Gli affari non si trovano...
si aspettano!

---

# Slogan

Scegli il momento giusto per comprare.

---

# Obiettivo della V1

Realizzare una piattaforma funzionante che:

- permette la ricerca di un prodotto;
- mostra le varianti disponibili;
- analizza il prezzo;
- suggerisce il momento migliore per acquistare;
- consente l'acquisto tramite Amazon.

L'attivazione degli alert fa parte delle capacità previste per la V1. Il
backend per la creazione, la conferma, la gestione e il monitoraggio è
implementato. La decisione operativa corrente è **FULL con ALERT OFF**.
Creazione pubblica, monitoraggio automatico e Cron sono disattivati.
L'attivazione pubblica è rinviata a una futura decisione esplicitamente
autorizzata e richiede l'autorizzazione specifica di Amazon.

Le ottimizzazioni UX saranno implementate dopo la V1.

---

# Decisioni Definitive

## DD-001 - Risparmio Potenziale

Il Prezzo Obiettivo AFFARIO è il 25° percentile della Buy Box degli ultimi 90
giorni, ponderato per la durata dei prezzi osservati.

Il calcolo ricostruisce lo stato Buy Box al cutoff dei 90 giorni. I periodi in
cui la Buy Box non è disponibile non entrano nella distribuzione dei prezzi.

La qualità minima richiede:

- stato Buy Box disponibile al cutoff;
- serie non troncata;
- almeno 4 osservazioni valide;
- almeno 7 giorni di copertura temporale;
- almeno 7 giorni complessivi con Buy Box valida.

Il Prezzo Obiettivo viene arrotondato ai 5 € soltanto dopo il calcolo
statistico.

Il Risparmio Potenziale è:

prezzo attuale - Prezzo Obiettivo AFFARIO.

Viene mostrato soltanto se positivo ed è arrotondato ai 5 €. Se il prezzo
attuale è minore o uguale al target, lo stato è `NOT_APPLICABLE` e non vengono
mostrati né "0 €" né un Prezzo Obiettivo consumer.

Prezzo Obiettivo e Risparmio Potenziale descrivono lo storico osservato: non
sono previsioni temporali né promesse di raggiungimento.

---

## DD-002 - Fasce Affario Score

80 - 100

🟢 Ottimo momento per acquistare

65 - 79

🟢 Buon prezzo

50 - 64

🟡 Prezzo nella media

0 - 49

🔴 Conviene aspettare

---

## DD-003 - Verdetto

Il Verdetto NON viene mai scritto manualmente.

È sempre generato automaticamente
dall'Affario Score.

---

## DD-004 - Evidenza del Risparmio Potenziale

Score >= 80

Il Risparmio Potenziale è poco evidente.

Colore giallo.

Perché il messaggio principale è:

Compra.

---

Score 65-79

Risparmio Potenziale normale.

Colore verde.

---

Score <65

Il Risparmio Potenziale diventa il messaggio principale.

Colore verde intenso.

---

## DD-005 - Ricerca e scoperta quotidiana per convenienza

Decisione del 27 dicembre 2026. La ricerca di un prodotto resta centrale.
La sezione «Oggi AFFARIO consiglia» affiancherà la ricerca per chi vuole
scoprire opportunità senza avere già in mente un modello. La vetrina è
approvata come direzione di prodotto e ancora da implementare.

La selezione privilegia linee di fascia medio-alta e marchi riconoscibili
anche nei negozi fisici. Le vendite orientano la scelta dei prodotti da
esaminare. La convenienza effettiva determina quali proporre. Notorietà,
commissioni e priorità di ricerca non modificano Score o verdetto.
È preferibile mostrare meno prodotti che riempire una sezione con offerte
deboli. «Oggi AFFARIO sconsiglia» è fuori dal perimetro attuale.

### Soglie di ammissione alle vetrine

La soglia è inclusiva e si applica alla **media Buy Box degli ultimi 90
giorni della variante esatta**. Il prezzo attuale può scendere sotto la
soglia. Il prezzo di listino e i prezzi dei negozi fisici non entrano
nel calcolo. Senza una media valida la candidatura resta esclusa.

| Categoria | Media minima a 90 giorni |
|---|---:|
| Smartphone | 300 € |
| Gaming & Informatica | 50 € |
| Audio & Wearable | 50 € |
| Beauty & Cura persona | 50 € |
| Pet & Cura animale | 50 € |
| Casa & Elettrodomestici | 300 € |
| Smart TV & Home Cinema | 300 € |

Esempio illustrativo. Con una media di 399 € e un prezzo di 249 €, uno
smartphone supera il filtro di fascia. Per pubblicarlo occorre comunque
verificarne la convenienza. Con una media di 299,99 € resta fuori dalla
vetrina ma continua a essere ricercabile.

Questi filtri valgono solo per le vetrine. Rimangono invariati la ricerca
libera, l'analisi su richiesta e le DD-001–004. La differenza fra media e
prezzo attuale è distinta dal Risparmio Potenziale della DD-001.

Il limite Keepa per tutte le vetrine insieme è il **20% della capacità
giornaliera**, utilizzabile solo se migliora la selezione. Priorità alle
richieste degli utenti. Per le ipotesi da validare e i marchi candidati
vedere [Piano vetrine](VETRINE_AFFARIO.md).

---

# Regole di sviluppo

Prima funziona.

Poi si ottimizza.

Le modifiche grafiche vengono rinviate dopo il completamento della V1.

Ogni nuova funzionalità deve aumentare il valore del prodotto.

---

# Architettura

La homepage rende `DemoHome`, con `Hero` per il campo di ricerca collegato
all'API reale. `ProductList` presenta le famiglie e `ProductVariantSelector`
guida la scelta fino all'ASIN esatto. Con **Analizza il prezzo**, l'API
interroga il motore AFFARIO e `ProductPriceAnalysis` mostra il risultato.

---

# Roadmap

V1

- Ricerca
- Varianti prodotto
- Scheda di analisi (`ProductPriceAnalysis`)
- Motore Affario
- Oggi AFFARIO consiglia (post-lancio, progettazione DD-005)
- Alert (backend implementato, attivazione pubblica rinviata)
- Amazon

V2

- Recensioni verificate
- Esperienze di acquisto
- Analytics
- Ottimizzazioni UX
