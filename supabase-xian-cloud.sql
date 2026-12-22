-- Dedicated Xian tables. Does not alter shop configuration, orders or profiles.
begin;
create table if not exists public.xian_documents (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 0 check (revision >= 0),
  body jsonb not null,
  updated_at timestamptz not null default now(),
  constraint xian_document_shape check (
    jsonb_typeof(body)='object' and body ?& array['people','records','rates','issues']
    and jsonb_typeof(body->'people')='array'
    and jsonb_typeof(body->'records')='array'
    and jsonb_typeof(body->'rates')='object'
    and jsonb_typeof(body->'issues')='array'
  )
);
create table if not exists public.xian_history (
  owner_id uuid not null references auth.users(id) on delete cascade,
  revision bigint not null,
  created_at timestamptz not null default now(),
  before_body jsonb not null,
  after_body jsonb not null,
  primary key(owner_id,revision)
);
alter table public.xian_documents enable row level security;
alter table public.xian_history enable row level security;
drop policy if exists xian_documents_owner_select on public.xian_documents;
create policy xian_documents_owner_select on public.xian_documents
  for select to authenticated using ((select auth.uid())=owner_id);
drop policy if exists xian_history_owner_select on public.xian_history;
create policy xian_history_owner_select on public.xian_history
  for select to authenticated using ((select auth.uid())=owner_id);
revoke all on public.xian_documents,public.xian_history from public,anon,authenticated;
grant select on public.xian_documents,public.xian_history to authenticated;

-- Only this RPC writes records. Revision check + row lock prevent lost updates.
create or replace function public.xian_save_document(p_expected_revision bigint,p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  old_doc public.xian_documents%rowtype;
  next_revision bigint;
begin
  if uid is null then raise exception 'authentication required' using errcode='28000'; end if;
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
