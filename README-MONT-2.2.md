# MONT 2.2 — avansi, obračun plata i finansijska namjena popisa

## Instalacija

Primijeniti na granu `mont-manual-v2` nakon MONT 2.1 korekcija novca i djelimičnog popisa (12/13). Ne pokretati stare reset/migracije.

1. `git apply --check ~/Downloads/MONT-2.2-finansije.patch`, zatim `git apply ~/Downloads/MONT-2.2-finansije.patch`.
2. `npm test && npm run typecheck && npm run build` (Node 22).
3. Jednokratno izvršiti **supabase/14_MONT_2_2.sql** u Supabase SQL Editoru kao cjelinu. Transakcija i kompatibilnost prethodne instalacije provjerene su prije izmjene šeme. Instalacija ne briše, ne ispravlja i ne preračunava postojeći lager, promet, smjene ili isplate.
4. Izvršiti **supabase/15_VERIFY_MONT_2_2_READ_ONLY.sql**. Svi booleanski rezultati trebaju biti true. Brojevi smjena, lagera, isplata i popisa moraju ostati isti (osim eventualnog tekućeg stvarnog rada). Nove raspodjele i označena usklađivanja pri prvoj instalaciji su 0.
5. Tek nakon provjere commit/push na aktivnu granu `mont-manual-v2`, Vercel Production Ready i tvrdo osvježavanje.
6. Provjeriti stvarni rad u testnoj bazi: nova isplata sa dvije planirane i jednom odrađenom smjenom, slobodan avans, naknadna raspodjela, promjena rasporeda, korekcija izvora i iznosa, storno, klasifikacija kontrolnog popisa, pokušaj radničkog naloga. Ne knjižiti fiktivne isplate u produkciji. U produkciji koristiti stvarne postojeće zapise.

## Kako koristiti

- **Radnice i plate**: izaberi mjesec i po potrebi radnicu. Pregled obračuna je identičan P&L-u. Za pojedinačne smjene možeš izabrati i budući mjesec.
- **Nova isplata ili avans**: odaberi radnicu, stvarni datum i iznos isplate, izvor novca, namjenu. Za dnevnice izaberi Smjene / slobodni avans. Možeš označiti odrađene i buduće planirane smjene i upisati djelimičan iznos. Izaberi drugi mjesec smjena bez gubitka prethodno odabranih stavki. Raspodjela ne smije preći isplatu niti ukupnu dnevnicu po smjeni.
- Ako raspored nije unesen, sačuvaj avans bez označenih smjena. Kada ih uneseš, u Istoriji isplata klikni Uredi / rasporedi. Ne evidentiraj novac ponovo. Raspoređen iznos automatski prelazi iz rezervisanog u pokriveno kada se smjena odradi. Slobodni avans ne pripisuje se proizvoljno; potrebno ga je rasporediti.
- Ako raspored ili stopa promijene važeće pokriće, višak ostaje slobodan kod originalne radnice. Ne prelazi na drugu radnicu. Upozorenje u istoriji omogućava novu raspodjelu. U slučaju kasnije korekcije stope, iznosi pokriveni po smjeni ograničeni su važećom dnevnicom.
- Ranije isplate ostaju vezane za raniji obračunski mjesec bez oznake konkretnih smjena. Po želji ih uredi u istoriji i prebaci na raspodjelu po smjenama; nema automatskog nagađanja koja je smjena ranije plaćena. Ako postoji takva periodična isplata ili slobodan avans, provjeri prije nove stvarne uplate.
- Ajla: isplata / avans za obračunski mjesec (može i budući); isplata u cash flow ulazi na stvarni datum. Ako preplatiš mjesec, avans se prikazuje kao preplata tog mjeseca; nije automatski pripisan drugom mjesecu.
- Korekcije admin isplata (iznos, datum, radnica, izvor, mjesec, raspodjela) i storno uz razlog, prije/poslije u Istoriji izmjena. Storno pogrešnog zapisa nije povrat gotovine. Stvarni povrat novca evidentirati odgovarajućim novčanim kretanjem; ne stornirati stvarne isplate radi brisanja istorije.
- Isplata iz zaključene smjene: ovdje možeš urediti raspodjelu i izvor, ali stvarni iznos i ostala polja ostaju pod postojećim pravilima odobrene korekcije smjene. Ako ima raspodjelu, prije ispravke same smjene vrati tu isplatu na obračunski mjesec (uz razlog); poslije korekcije provjeri izvor i obnovi raspodjelu. Time se sprečava da korekcija smjene tiho obriše avans.
- Obračun zarade u oba modula koristi iste istorijske stope i mjesečne korekcije. Izmjena ugovorene stope je od datuma promjene; korekciju konkretnog mjeseca unesi u zajedničkom obračunu. Moguće je vratiti automatski obračun uz razlog. Mjesečni iznos nije automatski proporcionalan dijelu početnog mjeseca, pa ga po potrebi ispravi. P&L ostaje mjesečni.
- **Finansije → Mjesečni P&L → Finansijska namjena kontrolnih popisa** ili **Popisne liste → Arhiva → Pregled**: samo popise koji su predstavljali početnu nivelaciju označi kao Početno usklađivanje. Novo početno usklađivanje može se označiti i prije odobrenja. Stanje robe ostaje nepromijenjeno; mijenja se samo ulazak neto razlike u P&L. Redovni kontrolni popis i dalje ulazi u rezultat. Nema automatskog označavanja postojećeg iznosa 729,24 KM jer moraju biti potvrđeni konkretni popisi.
- Djelimični popis, puna inventura, pravila negativnih količina, fiskalni izvještaji i radnički portal ostaju neizmijenjeni. Svi novi finansijski postupci samo za administratora.

## Provjere

46 automatizovanih testova: prethodnih 35 i 11 novih za rezervacije, raspodjele, promjene rasporeda/stope, djelimične isplate, storno, mjesečni avans, naslijeđene isplate, namjenu popisa i jedinstven izračun. TypeScript/build i izvršavanje SQL-a na stvarnoj šemi zahtijevaju provjeru u korisnikovoj instalaciji.
