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

Negli ultimi 90 giorni si sommano gli intervalli con Buy Box valida, anche
discontinui, senza arrotondare la durata. Le soglie V1 sono inclusive.

- **7 giorni** per Affario Score e consiglio.
- **45 giorni** per Prezzo Obiettivo e Risparmio Potenziale.
- **63 giorni** per l'ammissione alle vetrine, fermi gli altri criteri DD-005.

Lo stato noto al cutoff, anche se rilevato prima, vale fino al successivo
evento o allo snapshot. Gli intervalli sconosciuti o senza prezzo sono esclusi
sia dalla durata valida sia dal percentile. Non sono richiesti un prezzo al
cutoff o un numero minimo di osservazioni.

Il calcolo del target richiede anche prezzo corrente valido e serie non
troncata. Sotto i 45 giorni si mantengono Score, consiglio, minimo e media
quando validi, senza mostrare target, risparmio o messaggi aggiuntivi.

La soglia di 45 giorni bilancia copertura e frequenza di raggiungimento
osservata nella fase 1C.2F-BIS. Su 63 ASIN e 454 rilevazioni retrospettive,
48/63 prodotti erano coperti alla data di acquisizione. Tra i casi con
risparmio positivo e 30 giorni successivi osservabili, 54/103 target sono
stati raggiunti entro 30 giorni (52,4%), di cui 51/103 per almeno 24 ore
consecutive. La media dei tassi con pari peso per ASIN è stata del 61,8%.
Sono evidenze esplorative, senza garanzia predittiva. La soglia verrà
rivalutata su un campione più ampio di ricerche ordinarie.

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

Decisione del 27 dicembre 2026. La strategia Vetrine V2.2 è approvata per
il post-lancio e ancora da implementare. La ricerca libera resta centrale.
Sotto la ricerca, **«I 5 migliori affari di oggi»** riunirà fino a 5 prodotti
già pubblicati nelle sette categorie, in ordine di record assoluto, a 365
e a 180 giorni. I record esclusivamente trimestrali restano nelle categorie.

### Regole di selezione approvate

- Fino a 5 pubblicati per ciascuna delle 7 categorie, per un massimo di
  35 prodotti pubblicati. La Top 5 riusa questi prodotti.
- Una sola variante per famiglia e al massimo 2 prodotti dello stesso
  marchio per categoria.
- In ciascuna categoria dare precedenza ai nuovi minimi assoluti, poi
  ai nuovi minimi a 365, 180 e infine 90 giorni, in quest'ordine.
- Assegnare la migliore classe dimostrabile in cui la Buy Box attuale migliori
  il precedente minimo della variante di almeno il 3%, prima degli arrotondamenti.
  Escludere dal minimo l’intero periodo continuo dell’offerta corrente.
- Richiedere almeno il 70% di copertura temporale valida della Buy Box negli
  ultimi 90 giorni (63 giorni) e dati sufficienti a dimostrare il record
  sulla finestra della classe assegnata.
- Nessun obbligo di completamento. Sia le categorie sia la sezione
  principale possono avere meno di 5 prodotti o restare vuote.

La selezione privilegia linee di fascia medio-alta e marchi riconoscibili
anche nei negozi fisici. Le vendite orientano la scelta dei prodotti da
esaminare. La convenienza effettiva determina quali proporre. Notorietà,
commissioni e priorità di ricerca non modificano Score o verdetto.
La selezione riguarda prodotti consumer di fascia medio-alta. Sono esclusi
hardware enterprise e industriale e workstation prevalentemente B2B. I notebook
professionali si valutano singolarmente. Al momento non si applica un prezzo massimo.
«Oggi AFFARIO sconsiglia» è fuori dal perimetro attuale.

### Soglie di ammissione alle vetrine

La soglia è inclusiva e si applica alla **media Buy Box degli ultimi 90
giorni della variante esatta**. Il prezzo attuale può scendere sotto la
soglia. Il prezzo di listino e i prezzi dei negozi fisici non entrano
nel calcolo. Senza una media valida la candidatura resta esclusa.

| Categoria | Media minima iniziale a 90 giorni |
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
verificare il nuovo minimo e gli altri criteri. Con una media di 299,99 €
resta fuori dalla vetrina ma continua a essere ricercabile.

Questi filtri valgono solo per le vetrine. Rimangono invariati la ricerca
libera, l'analisi su richiesta e le DD-001–004. La differenza fra media e
prezzo attuale è distinta dal Risparmio Potenziale della DD-001.

Il limite Keepa per tutte le vetrine insieme è il **20% della capacità
giornaliera**, utilizzabile solo se migliora la selezione. Priorità alle
richieste degli utenti. Per le ipotesi da validare e i marchi candidati
vedere [Piano vetrine](VETRINE_AFFARIO.md).

### V2.2 — Interfacce e identità della variante · 28 dicembre 2026

Approvate le [anteprime della homepage e dell’area amministrativa](VETRINE_AFFARIO.md).
La homepage mantiene la ricerca al centro. La scheda spiega il record
e mostra ultimo prezzo, minimo precedente e differenza. Sono omessi
giorno, ora, riga di simulazione e comando «Come li scegliamo».
Il calcolo continua a includere la spedizione.

**Vincolo di pubblicazione.** Modello, variante, immagine, Buy Box,
storico e link devono riferirsi allo stesso ASIN esatto. Una ricerca
per ASIN deve preselezionare proprio quella variante. Una nuova scelta
esplicita richiede l’analisi del nuovo ASIN. Se l’identità è incerta
o discordante, impedire il collegamento e la pubblicazione, anche
in Top 5 e nelle sostituzioni.

L’amministratore può aprire «Vedi su Amazon» per il controllo manuale
prima della pubblicazione. La destinazione è identica a quella pubblica,
con tag `affario-21`. Il controllo manuale affianca le verifiche automatiche.

### Decisione A8 — Riconoscimento ASIN

1. Se l'ASIN esatto è presente fra le varianti locali o esterne,
   preselezionare esclusivamente la variante richiesta.
2. Se una query con prefisso `B0` seguito da otto caratteri alfanumerici
   non corrisponde a una variante, non sostituirla automaticamente. Mostrare
   «Non abbiamo trovato la variante corrispondente a questo ASIN. Verifica
   il codice e riprova.»
3. Per altre stringhe di dieci caratteri senza corrispondenza ASIN,
   preservare integralmente la ricerca testuale ordinaria.
4. Usare la stessa normalizzazione nel frontend e nel backend. Accettare
   maiuscole, minuscole e spazi esterni e trattare in modo coerente la
   punteggiatura finale.
5. Evitare la concatenazione arbitraria di frammenti per ricostruire un ASIN.
6. Trattare un ASIN accompagnato da altre parole come ricerca testuale ordinaria.
7. Distinguere l'assenza di risultati dagli errori tecnici del provider.
8. Usare il prefisso `B0` come convenzione prudenziale, senza farne un
   criterio universale di validità degli ASIN.
9. Preservare il comportamento preesistente di `preserveUnavailable`
   nelle ricerche testuali.

### Ricerca libera — comportamento consolidato localmente

La ricerca esatta preseleziona l'ASIN richiesto. L'analisi parte su scelta
esplicita dell'utente. Durante una selezione incompleta i dati della famiglia
restano nascosti. Immagine, prezzo, disponibilità e analisi della variante
seguono l'ASIN selezionato. Le risposte obsolete vengono scartate.

In FULL e REVIEW, un redirect segnalato sospende la CTA Amazon e mostra
un avviso lasciando consultabile l'analisi. Un flag sconosciuto mantiene
il comportamento ordinario senza certificare la destinazione. Il parent ASIN
raggruppa le varianti. La CTA consentita usa l'ASIN esatto e il tag `affario-21`.

Prezzo assente, storico insufficiente e statistiche mancanti o incoerenti
ricevono messaggi distinti. Minimo e media sono mostrati quando validi e
previsti dalla modalità pubblica. La nota «Immagine indicativa. Il colore
può variare.» accompagna le immagini nelle famiglie con colori distinti.
Il placeholder rimane senza nota e l'indicazione del colore scelto resta visibile.

### Gestione editoriale vigente — decisioni 2B.1–2B.13

Le specifiche operative approvate sono nel [Piano Vetrine](VETRINE_AFFARIO.md).
Il [disegno tecnico del database](VETRINE_DATABASE_DESIGN.md) consolida le
decisioni 2C.1–2C.8. L'alternativa A è il riferimento preliminare per il lancio.
L'approvazione dello schema fisico è riservata alla Fase 2G.
L'amministratore controlla la selezione in un'area privata e autenticata.
Per categoria si gestiscono al massimo 5 pubblicati, 5 riserve approvate e
5 nuove opportunità. Il massimo simultaneo è 105 posizioni, 35 per sezione.
Il precedente limite di 70 resta storico. Una nuova candidatura migliore
può sostituirne un'altra soltanto in **Nuove opportunità**.

Le durate iniziali sono 24 ore per Top 5 e Nuove opportunità e 72 ore
per pubblicati e riserve, con tolleranza di 24 ore solo per questi ultimi.
La validità economica resta indipendente. **Da riconfermare** consente
riconferme anche multiple previa verifica aggiornata. In tolleranza i
pubblicati validi restano visibili e le riserve sono utilizzabili previa
verifica completa. Al termine decadono. Le riserve scadute non sono
promuovibili e la Top 5 perde i prodotti decaduti dalla categoria.

La futura modalità ferie sospende scadenze editoriali e tolleranze,
inclusa la scadenza della Top 5. Alla disattivazione riprendono i tempi
residui. Proseguono i controlli programmati, le protezioni di identità e
disponibilità, la rimozione delle offerte invalide e le sostituzioni nelle
categorie con riserve approvate e verificate. La Top 5 resta manuale e
si nasconde se vuota di prodotti validi. Pausa notturna e budget Keepa
restano in vigore.

Per le categorie, dopo la sospensione di un pubblicato possono subentrare
soltanto riserve approvate e nuovamente verificate. AFFARIO propone la
priorità economica, modificabile dall'amministratore. Registrare le
sostituzioni. La Top 5 riusa esclusivamente i pubblicati delle classi
assoluto, 365 e 180 giorni, con selezione e sostituzione manuali.
La sua scadenza editoriale è indipendente dal rinnovo in categoria.

Durante prezzi invariati o in ribasso l'episodio prosegue se continuità e
disponibilità sono dimostrabili. Il primo aumento, anche di un centesimo,
o l'indisponibilità chiude l'episodio e sospende l'offerta. Le lacune
impongono sospensione prudenziale. Ogni nuovo episodio richiede una nuova
ammissione economica. Un ribasso cumulativo
di almeno il 3% rispetto al riferimento rinnova automaticamente la durata
editoriale se tutti i requisiti restano soddisfatti. Il riferimento parte
dal prezzo di pubblicazione e diventa il prezzo registrato all'ultimo
rinnovo. I ribassi inferiori al 3% non lo modificano. Il rinnovo è distinto
dal miglioramento minimo del record. Tornare a un minimo già raggiunto
non costituisce un nuovo record.

I controlli ordinari sono previsti ogni 60 minuti, con validità diurna
massima di 90 minuti. In Europe/Rome la pausa automatica è 00:00–06:00.
Solo le offerte verificate positivamente tra le 23:00 e le 23:59 possono
beneficiare della deroga economica fino alle 07:00. Scadenze note,
indisponibilità, invalidità e problemi di identità prevalgono. Alle 07:00
nascondere in lettura le offerte non riconfermate. La Top 5 condivide il
controllo dei pubblicati, prioritario tra le 06:00 e le 07:00.
La scadenza notturna nasconde il prodotto in lettura tramite valutazione
temporale, senza chiamate Keepa né attività automatiche. Le sostituzioni
possono riprendere dalle 06:00 previa verifica della riserva. L'avviso comune invita
a verificare il prezzo su Amazon e si rimuove al termine delle verifiche
pertinenti. Alle 06:00 la precedenza spetta ai pubblicati. Ricerca libera
e analisi su richiesta restano disponibili.

Sono previste esclusioni per offerta, prodotto o famiglia certa, che
valgono soltanto per le vetrine. Riproporre un'offerta esclusa richiede
un ulteriore ribasso di almeno il 3% e requisiti confermati. Le esclusioni
per ASIN o famiglia valgono fino alla riabilitazione manuale.

Marchi, priorità di ricerca Alta/Normale/Ridotta, soglie economiche,
sottocategorie interne, diversificazione, durate, tolleranze, frequenze
entro il budget e quantità entro i massimi sono configurabili, con
tracciabilità delle modifiche amministrative. Le soglie in tabella sono
i valori iniziali della media Buy Box valida a 90 giorni dell'ASIN esatto.
Le sottocategorie ereditano la soglia della categoria salvo personalizzazione.
Nelle categorie diversificate si preferiscono al massimo due prodotti
per sottocategoria, con deroga editoriale e senza applicare la preferenza
a Smartphone. Nelle pubblicazioni restano il limite di due prodotti
per marchio e categoria e quello di una variante per famiglia. Riserve
e nuove opportunità ammettono più varianti della stessa famiglia senza
una quota specifica di marchio. Un ASIN occupa al massimo una delle
105 posizioni. Le promozioni rispettano i limiti pubblici.

Il 3% minimo del record, i 63 giorni di Buy Box valida su 90, le soglie
Score e Risparmio Potenziale, gli algoritmi economici, l'identità ASIN e
il budget Keepa massimo del 20% sono protetti. Per modificarli serve una
decisione progettuale esplicita. Le stime precedenti non certificano la
sostenibilità delle 105 posizioni.

### V2.1 — Gestione editoriale semiautomatica, riferimento storico

Le regole qui sotto documentano lo scenario precedente. Per capacità,
scadenze, notte e sostituzioni valgono le decisioni 2B.1–2B.13 sopra.

L'amministratore selezionerà e ordinerà manualmente le offerte in un'area
privata e autenticata. I quattro stati editoriali sono **candidato da
valutare**, **pubblicato**, **riserva approvata** ed **escluso**.
Il limite è di 10 candidati complessivi per categoria e 70 in totale,
con al massimo 5 prodotti pubblicati e fino a 5 riserve approvate per
categoria. L'amministratore sceglierà «I 5 migliori affari di oggi»
fra i pubblicati seguendo la cascata della Top 5.

L’area amministrativa segnalerà ribassi eccezionali, spedizioni elevate,
scostamenti anomali fra media e mediana, famiglie prodotto incerte, prodotti
potenzialmente professionali e storico insufficiente. Le anomalie economiche
rilevanti richiederanno una conferma editoriale supplementare. Sono da validare
due soglie di segnalazione: ribasso sul precedente record superiore al 30%
e spedizione superiore al 10% del totale comprensivo di spedizione.

La ricerca delle occasioni sarà diversificata, con priorità dinamica alle categorie
con meno candidati idonei. La ripartizione iniziale è sperimentale: 60% delle
ricerche su minimi e ribassi percentuali, 25% su prodotti popolari e più venduti,
15% su marchi e sottocategorie mirati. Fattibilità e costi andranno verificati
entro il tetto Keepa del 20%, rivalutando la stima V2.1 di 4.492 token medi al giorno.

Un pulsante dedicato permetterà all'amministratore di verificare un'offerta.
Le offerte divenute invalide saranno rimosse automaticamente. Solo una
riserva approvata potrà subentrare, dopo una nuova verifica di prezzo,
disponibilità, record e requisiti di ammissione. In assenza di una riserva
idonea il posto resterà vuoto.

La programmazione usa l'ora locale Europe/Rome, inclusi i cambi d'ora.
Dalle 00:00 alle 06:00 le attività automatiche delle vetrine, comprese le
sostituzioni, sono sospese. La ricerca di occasioni e la verifica delle
riserve sono previste alle 06:00, 12:00 e 18:00. Per i pubblicati si prevede
una verifica ogni 60 minuti dalle 06:00 alle 23:59, distribuita durante
l'ora. Alle 06:00 la verifica dei pubblicati precede la ricerca di candidati.
Le frequenze sono obiettivi operativi da validare.

Ricerca libera e analisi su richiesta restano sempre disponibili. La homepage
leggerà dati già preparati, senza chiamate Keepa per caricare le vetrine, e
mostrerà l’ultimo prezzo rilevato senza indicazioni temporali pubbliche. La scadenza notturna dei dati e la
visibilità delle offerte in attesa di ricontrollo richiedono validazione.
La fascia notturna potrà servire in futuro al monitoraggio alert solo dopo
una decisione separata di attivazione. Vale **FULL con ALERT OFF**, con
monitoraggio disattivato, Cron alert inattivo, priorità alle richieste
interattive e riserva Keepa preservata.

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

## Direzione dati approvata — Fase 2A.3

Valorizzare, in modo esteso e controllato, anche le informazioni economiche
già acquisite sui prodotti scartati dalle vetrine. In progettazione
distinguere catalogo, dati economici normalizzati, dati originali dei
fornitori, decisioni economiche AFFARIO, decisioni editoriali, statistiche
aggregate e futuri modelli predittivi. Prevedere provenienza, versione
dell'algoritmo, regole di conservazione e cancellazione selettiva.
Nessuna nuova raccolta è autorizzata.

Il futuro database dovrà consentire di integrare fornitori aggiuntivi
senza una riprogettazione generale.

| Fonte | Ruolo previsto |
| --- | --- |
| Keepa | Storico prezzi, individuazione di opportunità e analisi temporali |
| Amazon Creators API | Identità commerciale, varianti, immagini, prezzo e disponibilità, collegamenti commerciali e verifiche incrociate |
| AFFARIO | Algoritmi proprietari, convenienza, Score, Risparmio Potenziale, selezione editoriale e futura componente predittiva |

Validare le capacità effettive di Amazon dopo l'ottenimento dell'accesso.
Tenere rigorosamente distinti i dati per fonte e le rispettive condizioni
di conservazione. L'eventuale uso dei dati Amazon negli archivi storici o
predittivi richiede una verifica specifica.

### Condizioni contrattuali Keepa

Evidenze fornite dal titolare ed esaminate da ChatGPT. Corrispondenza Keepa
del 18 agosto 2026, «Clarification on permitted commercial use of Keepa
API», e `KeepaTerms-2026-11-16.pdf` allegato alla conferma d'ordine
dell'abbonamento API, articolo 18, paragrafi 6, 7 e 8.

Durante la validità dell'abbonamento, entro i termini contrattuali, sono
consentiti archiviazione, caching ed elaborazione dei dati, analisi
storiche e statistiche, visualizzazione pubblica, raccomandazioni e alert,
servizi gratuiti e a pagamento, addestramento e utilizzo di modelli ML ed
elaborazioni commerciali proprietarie.

La redistribuzione dei dati stessi come prodotto, dataset, feed, accesso
programmatico o rivendita richiede consenso preventivo scritto.

Alla cessazione del contratto, interrompere le nuove acquisizioni,
cessare l'uso corrente e cancellare i dati sorgente entro 60 giorni.
Le eccezioni per documentazione interna, risultati già consegnati, backup,
obblighi legali e modelli addestrati si applicano nei limiti del paragrafo 8.
Valutare dati sorgente ed elaborazioni per categoria e condizioni applicabili.
Restano da verificare separatamente diritti di terzi e condizioni Amazon.

## Obiettivo commerciale V1

Raggiungere almeno **10 vendite idonee negli ultimi 30 giorni** è l'obiettivo
prioritario per accedere alle funzionalità Amazon previste. In futuro,
valutare un cruscotto amministrativo commerciale con visite, ricerche,
analisi, clic Amazon, vendite idonee e conversioni aggregate, secondo la
disponibilità dei dati e nel rispetto della privacy. La direzione non
autorizza nuova raccolta o modifica del tracking.

## Strategie dati e amministrazione — Fase 2B.16

Sono approvate la conservazione analitica dei prodotti valutati e scartati
e la futura strategia di aggiornamento per attivi, interessanti e
archiviati. Riutilizzare le strutture compatibili e mantenere distinguibili
fonte, osservazione disponibile all'epoca, recupero retrospettivo e versione
delle regole. Retention e granularità dipendono da costi e licenze. Le
strutture concettuali sono preliminari. Tabelle, colonne, chiavi, indici
e relazioni fisiche sono proposti nel [disegno tecnico](VETRINE_DATABASE_DESIGN.md)
e restano da approvare in 2G.

Per le vetrine, a regime la ripartizione sperimentale è 60% ricerca generale
Keepa, 25% domanda aggregata dagli utenti AFFARIO e 15% ricerca mirata per
marchi e sottocategorie. Inizialmente è proposto l'80% / 0% / 20%, in attesa
di contatori autorizzati e rappresentativi. La domanda riguarda gli ASIN
più analizzati dagli utenti AFFARIO e orienta la frequenza della ricerca. Score e criteri economici restano invariati.
Priorità operative, budget dinamico, registri, notifiche e sicurezza
amministrativa sono descritti nel [Piano Vetrine](VETRINE_AFFARIO.md).
Restano il tetto Keepa del 20% e la verifica di sostenibilità delle 105
posizioni. Le precedenti ipotesi e simulazioni restano storiche.

L'archivio statistico anonimo, la misurazione retrospettiva e la doppia
ponderazione sono predisposizioni per sviluppi futuri. Le classi di ribasso
sono sperimentali e non modificano DD-001–005. Vedere
[Visione Futura](AFFARIO_VISIONE_FUTURA.md). Conservazione e accessi devono
rispettare la separazione fra fonti e le licenze già documentate.
Nuove raccolte e implementazione predittiva richiedono autorizzazione
separata. Resta **FULL con ALERT OFF**.

# Roadmap

V1

- Ricerca
- Varianti prodotto
- Scheda di analisi (`ProductPriceAnalysis`)
- Motore Affario
- Vetrine V2.2 (post-lancio, DD-005). Anteprime approvate. Implementare
  i controlli editoriali sull’ASIN e le vetrine dopo la verifica Production
  del flusso di ricerca già collaudato localmente. La validazione operativa
  seguirà su più cicli e in diversi periodi dell’anno.
- Alert (backend implementato, attivazione pubblica rinviata)
- Amazon

V2

- Recensioni verificate
- Esperienze di acquisto
- Analytics
- Ottimizzazioni UX

## Visione futura

Le direzioni future comprendono misurazione anonima dell'affidabilità e
verifica retrospettiva dei consigli, probabilità di raggiungere il prezzo
obiettivo entro 7, 15 e 30 giorni, stima dei tempi di attesa e della durata
delle opportunità, evoluzione predittiva e prospettiva B2B. Implementazione
e nuova raccolta di dati richiedono un'autorizzazione separata.

In fase di progettazione del database delle vetrine, valutare le esigenze
informative e il riuso dei dati disponibili. La sequenza operativa è nello
[Stato progetto](AFFARIO_PROJECT_STATE.md). Le prospettive sono descritte
nella [Visione Futura](AFFARIO_VISIONE_FUTURA.md).
