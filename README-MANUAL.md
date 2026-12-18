# MONT 2.0 — ručni unos fiskalnih izvještaja

Ovo je parcijalna nadogradnja prethodne RC1 verzije (commit 67dcdb8 ili njegov merge), ne nova instalacija. Ne zamjenjuje package.json ili package-lock.json jer postojeći repozitorij sadrži sigurnosne nadogradnje PostCSS-a.

1. U čistom klonu MONT-GitHub-v2 ažuriraj main i kreiraj novu granu.
2. Raspakuj ZIP u korijen repozitorija (zamjena navedenih fajlova).
3. Node 22: `npm pkg delete scripts.postinstall`, `npm uninstall tesseract.js`, `git rm lib/ocr.ts scripts/copy-ocr.mjs`.
4. `npm test`, `npm run typecheck`, `npm audit --omit=dev`, zatim build s lokalnim ili testnim javnim Supabase vrijednostima. Ne commituj .env.local. Pregledaj git status i push na novu granu. Testiraj Preview prije merge.
5. Nakon objave može se izvršiti 07_disable_photo_uploads.sql: uklanja staru politiku za upload i zaustavlja Cron samo ako nema slika ni referenci. Ako postoje fotografije, Cron ostaje da ih očisti; Edge Function i bucket nisu obrisani. Ne brisati storage.objects direktnim SQL-om.

Ručni unos: odabir potvrđene fiskalne šifre, količina i stvarni ukupni iznos sa kase, kontrolni ukupni iznos. Prva smjena dnevni presjek; druga kumulativni dnevni izvještaj. I dalje se oduzima prva smjena u bazi. Dodatna potrošnja, magacin, isplate, lager i korekcije ostaju. Kamera/OCR i pregled slike uklonjeni iz admin i radničkog portala. Novi izvještaj šalje photo=null.

Sedam unit testova prolazi. TSX sintaksa provjerena transpileModule; potpuni typecheck, build i stvarno knjiženje potrebno je izvršiti na računaru i testnoj bazi. Ne unositi lažne promete u produkcijsku bazu. Originalni README opisuje prethodnu RC1 verziju i više nije mjerodavan za OCR.
