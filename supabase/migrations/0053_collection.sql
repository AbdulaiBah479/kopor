-- Standalone checkout and USSD receipts. Serialize callbacks on the request
-- and commit its status, sale and audit entry in the same database transaction.
create or replace function public.kopor_record_collection(
  p_org uuid, p_request uuid, p_ref text, p_status text, p_date date
) returns boolean
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  pr public.payment_requests%rowtype;
  stamp bigint := floor(extract(epoch from clock_timestamp()) * 1000);
begin
  if p_status is null or p_status not in ('pending','processing','completed','failed','expired','cancelled') then
    raise exception 'Invalid collection status';
  end if;
  select * into strict pr from public.payment_requests
    where id=p_request and org_id=p_org and provider_ref=p_ref
      and kind in ('checkout','ussd') and invoice_id is null and group_id is null
    for update;
  if pr.status='completed' or pr.status=p_status then return false; end if;
  update public.payment_requests set status=p_status, updated_at=stamp where id=pr.id;
  if p_status='completed' then
    insert into public.transactions
      (id,org_id,created_at,updated_at,type,category,amount,method,note,date,verified_ref)
    values (gen_random_uuid(),pr.org_id,stamp,stamp,'in','sale',pr.amount,'bank',
      trim(pr.note || ' ' || chr(183) || ' Monime ' || case when pr.kind='ussd' then 'USSD' else 'link' end),
      p_date,pr.provider_ref);
    insert into public.audit
      (id,org_id,created_at,updated_at,member_name,action,entity,entity_id,summary,at)
    values (gen_random_uuid(),pr.org_id,stamp,stamp,'Monime','create','transactions',pr.id,
      'Received ' || trim_scale(pr.amount::numeric / 100)::text || ' online',stamp);
  end if;
  return true;
end;
$$;
revoke all on function public.kopor_record_collection(uuid,uuid,text,text,date) from public, anon, authenticated;
grant execute on function public.kopor_record_collection(uuid,uuid,text,text,date) to service_role;
