begin;

-- This library is public to listen to. Uploads are issued only by the
-- music-upload Edge Function after checking this computer's upload credential.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'music-library', 'music-library', true, 52428800,
  array['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav',
        'audio/ogg','audio/flac','audio/x-flac','audio/opus',
        'audio/aiff','audio/x-aiff','audio/webm']
)
on conflict (id) do nothing;

create table if not exists public.music_tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 200),
  extension text not null check (extension in ('mp3','m4a','aac','wav','ogg','flac','opus','aif','aiff','weba')),
  size bigint not null check (size between 1 and 52428800),
  sha256 text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  object_path text not null unique,
  created_at timestamptz not null default now()
);
alter table public.music_tracks enable row level security;
revoke all on public.music_tracks from anon, authenticated;
grant select on public.music_tracks to anon, authenticated;
grant all on public.music_tracks to service_role;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public'
    and tablename = 'music_tracks' and policyname = 'music_tracks_public_listen') then
    create policy music_tracks_public_listen on public.music_tracks
      for select to anon, authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage'
    and tablename = 'objects' and policyname = 'music_no_browser_insert') then
    create policy music_no_browser_insert on storage.objects as restrictive
      for insert to anon, authenticated with check (bucket_id <> 'music-library');
    create policy music_no_browser_update on storage.objects as restrictive
      for update to anon, authenticated using (bucket_id <> 'music-library')
      with check (bucket_id <> 'music-library');
    create policy music_no_browser_delete on storage.objects as restrictive
      for delete to anon, authenticated using (bucket_id <> 'music-library');
  end if;
end $$;

commit;
