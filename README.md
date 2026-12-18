# MONT Management 2.0 — kandidat za testiranje (RC1)

Modernizovana Next.js aplikacija zasnovana na postojećem Supabase projektu MONT. **Ovo je razvojni paket, nije verifikovano produkcijsko izdanje.** Ne primjenjivati reset niti migraciju na aktivnu bazu prije testiranja. Nema lozinki, ključeva ni CSV-a sa nabavnim cijenama u repozitoriju. Fiskalni seed sadrži interne šifre, nazive i ID-jeve artikala, zato GitHub repozitorij neka bude PRIVATE.

## 1. Šta je urađeno

- Novi admin i mobilni portal radnica, moderni grafitno-svijetli dizajn.
- Prva smjena učitava kumulativni presjek, druga puni dnevni izvještaj; razlika po fiskalnoj šifri u bazi. Zatvaranje, promjene zaliha i evidencije isplata u jednoj SQL transakciji. Jedinstven datum/smjena, ograničenje po rasporedu za radnicu.
- Tesseract.js besplatni OCR u browseru, ručni unos, kontrola ukupnog prometa i obavezna potvrda; originalna fotografija u privatnom Storage bucketu. OCR nije testiran na stvarnom telefonu; engleski i srpski jezični podaci se preuzimaju putem mreže, fotografija se ne šalje OCR servisu. Radnica učitava samo potvrđene šifre.
- Dva odvojena lagera, bez prenosa robe. Dodatna potrošnja, prodaja magacina, isplate dnevnice i ostali troškovi iz kase.
- Popis i početno stanje, višak/manjak, odobrenje korekcije, memorisanje stanja pri zatvaranju. Početno stanje u prikazu smjene je stanje prije knjiženja smjene, ne stvarno stanje u 06:30; završno je stanje nakon knjiženja. Za korekciju se čuva original, a neposredno zahvaćene smjene se preračunavaju; kasniji istorijski presjeci ostaju onakvi kakvi su bili u trenutku knjiženja.
- Rasporedi, profili, plate/dnevnice i evidentiranje isplata, istorija cijena i revizija. Sigurnost RPC-ova, profil sa ograničenim direktnim čitanjem, pristup ostalim tabelama kroz sigurnosne funkcije.
- CSV izvoz (otvara se u Excelu), štampa u PDF kroz browser, web manifest za dodavanje na početni ekran. Liste nabavke koriste cilj 2 × minimum lagera.

## 2. Redoslijed — NIŠTA NE BRISATI NA POČETKU

### Priprema na računaru, bez izmjene Supabasea

1. Sačuvaj originalni ZIP i trenutni GitHub commit; repozitorij drži privatnim. Ne prepisuj produkcijsku granu, koristi posebnu granu `mont-2-preview` ili zaseban testni repozitorij.
2. Raspakuj ovaj ZIP i otvori Terminal u folderu `MONT-2.0-RC1`. Potreban je Node.js 22.
3. Pokreni `npm install` (kreira novi package-lock.json i kopira lokalne OCR worker/core resurse), `npm test`, `npm run typecheck`, `npm audit` i `npm run build`. Prije builda postavi `.env.local` sa `NEXT_PUBLIC_SUPABASE_URL` i `NEXT_PUBLIC_SUPABASE_ANON_KEY` TESTNOG projekta (vidi .env.example). Ne šalji tajne ključeve i ne commituj `.env.local`.
4. Next.js je nadograđen na 15.5.31 zbog sigurnosnih zakrpa iz decembra 2026. React 19.2 i Tesseract v5 koriste novi lockfile; paket nije mogao biti instaliran u ovom okruženju bez mreže. Obavezno sačuvaj novo generisani lockfile u GitHub. Ako build ili audit prijave problem, ne objavljuj produkciju.

### Testna baza

5. U Supabase napravi provjerenu sigurnosnu kopiju (baza, auth, eventualne datoteke) i odvojeni TESTNI projekat/obnovljenu kopiju. Ovaj SQL je migracija postojeće strukture, nije instalacija na praznoj bazi. Kopija mora sadržati originalne tabele, artikle sa istim UUID-ovima i aktivnog admina. Ne dijeli lozinke, service_role ni backup na GitHubu.
6. U testnom SQL Editoru otvori `supabase/00_PRECHECK_READ_ONLY.sql`. Izvrši `01_install.sql` jednom, zatim `02_fiscal_codes.sql`. Pokreni `04_VERIFY_READ_ONLY.sql`. Migracija mijenja privilegije stare aplikacije i blokira stare RPC-ove; zato je ne izvršavaj na aktivnom projektu dok se stara aplikacija koristi. Ako SQL vrati grešku, ništa dalje ne pokreći. Skripte su u transakciji, ali pregledaj ishod.
7. Prijavi se u novi portal pomoću postojećeg admina i provjeri katalog, zatim **samo u testnoj bazi** izvrši `03_RESET_ONLY_AFTER_BACKUP.sql`. Skripta briše stare evidencije, dobavljače, sve radničke profile, postavlja lager na nulu i zadržava jedan aktivan admin profil te artikle (uključujući postojeće cijene i jedinice). Stari Auth nalozi ostaju bez profila i nemaju pristup; ukloni ih kroz Authentication > Users nakon provjere. Admina ne briši dok nemaš provjeren novi admin nalog.
8. U Authentication > Users kreiraj nove korisnike Ajla, Elvira, Ivona. U admin modulu Radnice i plate unesi njihova imena i UUID-ove iz Authentication. Podesi Ajlu kao mjesečnu (prvog za prethodni mjesec), Elviru i Ivonu kao dnevnice. Iznosi se unose kroz admin; ne postavljamo lažne iznose. Nalozi se kreiraju u Auth, a aktivacija/deaktivacija profila je u portalu.
9. Provjeri 102 fiskalne šifre; 87 imaju predloženu vezu. Sve kreću nepotvrđene. Opcija “Potvrdi podudarne nazive” olakšava odobravanje grupe istovjetnih naziva nakon pregleda. Ostale veze potvrdi ručno, a nedostajuće artikle dodaj. Naročito provjeri različite cappuccino proizvode, kafu s dodacima, točeno pivo, doze alkohola i HIDRA. Faktor je broj jedinica zalihe po prodajnoj jedinici, npr. 0,008 kg kafe. Ova verzija podržava jedan skladišni artikal po fiskalnoj šifri, ne višekomponentne recepture. Ne mapirati nepoznatu šifru naslijepo.
10. Unesi dva početna popisa: Šank i Magacin. Popuni sve aktivne artikle, sačuvaj popis, otvori ga u arhivi i odobri korekciju. Tek nakon oba početna popisa moguće je zaključiti smjene. Dodijeli raspored radnicama.
11. Prođi `tests/ACCEPTANCE.md`. Tek kada testovi prođu, postavi novi branch na GitHub i kreiraj Vercel Preview sa testnim environment varijablama. Ne poveži Preview s produkcijskom bazom. Provjeri i stvarne fotografije, pristup iz radničkog naloga i korekcije.

### Produkcija (poslije uspješnog testa)

12. Dogovori prekid rada; napravi novu provjerenu sigurnosnu kopiju stvarne baze. Izvrši instalaciju i seed na stvarnom projektu, zatim provjeri admina i tek nakon potvrde pokreni reset. Reset nije dio instalacije i ne izvršava se automatski. Obrisane interne poslovne evidencije čuvaj van aktivnog sistema prema obavezama čuvanja dokumentacije; ne radi brisanje fiskalnih ili zakonski obaveznih evidencija iz fiskalne kase.
13. Kreiraj radnice, potvrdi šifre, unesi početne popise, raspored i stvarne cijene. Promoviši novu verziju na Vercelu koristeći produkcijske environment varijable. Ponovo provjeri zaključavanje i pristup prije korištenja u radu.

## 3. Granice ovog kandidata

- Pokrenuti su testovi parsera nad ručnom transkripcijom poslane fotografije, ne nad OCR izlazom. TypeScript/TSX sintaksa je provjerena transpileModule; kompletni build, typecheck, integracijski SQL i RLS testovi nisu izvršeni jer npm mreža i živa/testna baza nisu dostupni. Nije izvršena nijedna izmjena na Supabase/GitHub/Vercel.
- Finansijski pregled je bruto promet minus direktni trošak robe i evidentirani troškovi, **ne neto računovodstvena dobit**. Plate su zaseban obračun, trenutno koristi aktuelnu stopu. Za pouzdan obračun plata kroz promjene stopa, više normativnih sastojaka, FIFO/ponderisane cijene nabavke i PDV izvještaj potrebna je dopuna. Nabavni troškovi na prodaji koriste cijenu iz kataloga pri knjiženju, a prijemi pamte svoju cijenu. Korekcije postojećih fiskalnih šifara čuvaju raniji faktor i cijenu; kod ručnih dodataka i novih šifara pri korekciji koriste se trenutne vrijednosti. 
- PWA manifest omogućava osnovni instalabilni prikaz u podržanim browserima; nema offline knjiženja, service workera ni push obavještenja. Raspored se osvježava svakih 60 sekundi ili ručno. CSV je Excel-kompatibilan, nije native .xlsx; PDF je browser print. Izvještaj stanja nije fizički popis; fizički popis je zasebna funkcija.
- Prodaja magacina mora biti odvojena od fiskalnog presjeka šanka da se ne duplira. Ako jedan fiskalni izvještaj sadrži i magacin, ova verzija ne može automatski razvrstati lokacije; treba definisati način razdvajanja. Ne koristiti sistem za izbjegavanje fiskalnog evidentiranja prodaje. Povrati/refundacije i kumulativni negativni delta izvještaji traže ručnu kontrolu; zaključavanje je blokirano ako je kumulativna količina manja od prve.
- U ovoj verziji sigurnosni izvještaji i istorija se učitavaju u jednom RPC odgovoru bez ograničenja broja redova. Potrebna je provjera performansi i paginacija za veće količine. Korekcije prijema robe, zasebni cilj nabavke, automatizovani PDF/XLSX, potvrde izmjena rasporeda i višekomponentne recepture nisu u cijelosti implementirani.
