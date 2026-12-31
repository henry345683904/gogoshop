begin;
alter table public.music_tracks
  add column if not exists artist text not null default '',
  add column if not exists album text not null default '';
update public.music_tracks as tracks
set artist = credits.artist, album = credits.album
from (values
 ('47a2803c-5069-4718-830d-88c48fa5aa44'::uuid,'许光汉','许光汉'),
 ('715f9fb5-ba96-4d80-a9fd-da5dec4e87ab'::uuid,'许光汉','许光汉'),
 ('719b46ec-cf1c-4977-b3dc-95c87d6f09f5'::uuid,'卢广仲','大人中'),
 ('cc2968bd-ef0a-433f-a0f2-f9950f4977a9'::uuid,'卢广仲','HeartBreakFast 伤心早餐店'),
 ('7d9f2c00-e6fc-4ad8-a012-fa28ce881453'::uuid,'卢广仲','鱼仔'),
 ('7a39edac-381f-4c68-a95b-00ecff613b49'::uuid,'卢广仲','刻在我心底的名字'),
 ('5898b396-9ff7-4b3c-bdc8-d4b471242103'::uuid,'卢广仲','几分之几'),
 ('c203c862-c8cd-4a74-bbff-b869ec268115'::uuid,'丁世光 / MOE.莫维蒂','背面是我'),
 ('f8461c62-7bf4-409f-8355-fd46e2706525'::uuid,'丁世光','实况电影'),
 ('60cb355f-88e9-48bf-9017-99857f5107f4'::uuid,'丁世光','背面是我'),
 ('e0577c58-35d3-4aaa-8557-69e48e71d91b'::uuid,'丁世光','神经志'),
 ('8b90f591-9daf-446a-ba99-87cd8e660e37'::uuid,'丁世光','神经志'),
 ('cd58426e-2589-44f2-ae11-d6ef9d8453d5'::uuid,'丁世光','背面是我'),
 ('1f11b404-350d-4526-97d9-9144e80fd074'::uuid,'丁世光','神经志'),
 ('00bfd862-c98f-428c-8b41-4eb2df3a2b30'::uuid,'李友廷 / 曾沛慈','')
) as credits(id,artist,album)
where tracks.id = credits.id;
commit;
