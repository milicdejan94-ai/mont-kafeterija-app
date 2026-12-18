-- Izvršiti tek nakon što je ručna verzija objavljena i provjerena.
-- Ne briše fajlove, poslovne podatke ni evidencije smjena.
BEGIN;
DROP POLICY IF EXISTS mont_photo_insert ON storage.objects;
-- Zaustavi ranije zakazani posao samo ako nema fotografija ni referenci.
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='mont-reports')
 AND NOT EXISTS (SELECT 1 FROM public.mont_shifts WHERE photo IS NOT NULL) THEN
   PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='mont-photo-cleanup-hourly';
 END IF;
END $$;
COMMIT;
SELECT (SELECT count(*) FROM storage.objects WHERE bucket_id='mont-reports') AS fotografije,
       (SELECT count(*) FROM public.mont_shifts WHERE photo IS NOT NULL) AS smjene_sa_fotografijom,
       EXISTS(SELECT 1 FROM cron.job WHERE jobname='mont-photo-cleanup-hourly' AND active) AS cleanup_aktivan,
       EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='mont_photo_insert') AS stara_upload_politika;
