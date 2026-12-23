-- Apply only after creating the dedicated Auth user. Contains no password.
begin;
do $$ begin
  if not exists(select 1 from auth.users where lower(email)='xian@gogoshop.nz') then
    raise exception 'Create the dedicated xian auth account before applying this migration';
  end if;
end $$;
create or replace function public.xian_account_allowed()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from auth.users
    where id=auth.uid() and lower(email)='xian@gogoshop.nz'
  );
$$;
revoke all on function public.xian_account_allowed() from public,anon,authenticated;
grant execute on function public.xian_account_allowed() to authenticated;
drop policy if exists xian_documents_owner_select on public.xian_documents;
create policy xian_documents_owner_select on public.xian_documents
  for select to authenticated using ((select auth.uid())=owner_id and (select public.xian_account_allowed()));
drop policy if exists xian_history_owner_select on public.xian_history;
create policy xian_history_owner_select on public.xian_history
  for select to authenticated using ((select auth.uid())=owner_id and (select public.xian_account_allowed()));
create or replace function public.xian_save_document(p_expected_revision bigint,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  old_doc public.xian_documents%rowtype;
  next_revision bigint;
begin
  if uid is null then raise exception 'authentication required' using errcode='28000'; end if;
  if not public.xian_account_allowed() then
    raise exception 'This workbench is restricted to the dedicated xian account' using errcode='42501';
  end if;
  if p_body is null or jsonb_typeof(p_body)<>'object'
    or not(p_body ?& array['people','records','rates','issues'])
    or jsonb_typeof(p_body->'people')<>'array'
    or jsonb_typeof(p_body->'records')<>'array'
    or jsonb_typeof(p_body->'rates')<>'object'
    or jsonb_typeof(p_body->'issues')<>'array'
    or octet_length(p_body::text)>8000000
    then raise exception 'invalid document'; end if;
  insert into public.xian_documents(owner_id,revision,body)
    values(uid,0,'{"people":["先亚静"],"records":[],"rates":{},"issues":[]}'::jsonb)
    on conflict(owner_id) do nothing;
  select * into old_doc from public.xian_documents where owner_id=uid for update;
  if old_doc.revision<>p_expected_revision then
    raise exception 'XIAN_REVISION_CONFLICT' using errcode='40001';
  end if;
  next_revision := old_doc.revision+1;
  insert into public.xian_history(owner_id,revision,before_body,after_body)
    values(uid,next_revision,old_doc.body,p_body);
  update public.xian_documents set body=p_body,revision=next_revision,updated_at=now()
    where owner_id=uid;
  return jsonb_build_object('revision',next_revision);
end;
$$;
revoke all on function public.xian_save_document(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.xian_save_document(bigint,jsonb) to authenticated;
commit;
