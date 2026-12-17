-- Remove apenas os registos de demonstração criados pela versão anterior.
delete from public.notifications
where user_id like 'usr_demo_%'
   or data->>'referenceId' like 'MDJ-DEMO-%'
   or data->>'simulated' = 'true';

delete from public.notification_log
where data->>'status' = 'simulated';

delete from public.deposits
where id like 'dep_demo_%'
   or reference_id like 'MDJ-DEMO-%';

delete from public.app_users
where id like 'usr_demo_%';
