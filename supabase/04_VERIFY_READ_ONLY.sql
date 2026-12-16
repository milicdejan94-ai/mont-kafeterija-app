-- Run after migration and after reset. No modifications.
select * from public.mont_config;
select location,count(*) as rows,count(*) filter(where quantity<>0) as nonzero from public.stock_levels group by location;
select count(*) as fiscal_codes,count(*) filter(where product_id is not null) as suggested,count(*) filter(where confirmed) as confirmed from public.mont_codes;
select role,active,count(*) from public.profiles group by role,active;
select 'authenticated products.purchase_price' as access,has_column_privilege('authenticated','public.products','purchase_price','SELECT') as allowed
union all select 'authenticated products direct read',has_table_privilege('authenticated','public.products','SELECT')
union all select 'authenticated stock direct write',has_table_privilege('authenticated','public.stock_levels','UPDATE')
union all select 'authenticated legacy submit',has_function_privilege('authenticated','public.submit_consumption(text,text,text,text,uuid,jsonb,date)','EXECUTE')
union all select 'authenticated mont_move helper',has_function_privilege('authenticated','public.mont_move(uuid,text,numeric,text,uuid,numeric)','EXECUTE')
union all select 'authenticated mont_read',has_function_privilege('authenticated','public.mont_read()','EXECUTE');
select id,public,file_size_limit from storage.buckets where id='mont-reports';
