begin;
alter table public.music_tracks
  add column if not exists lyrics text not null default '',
  add column if not exists lyrics_format text not null default 'txt',
  add column if not exists lyrics_updated_at timestamptz;
alter table public.music_tracks
  add constraint music_lyrics_length check (length(lyrics) <= 100000),
  add constraint music_lyrics_format check (lyrics_format in ('lrc','txt'));
commit;
