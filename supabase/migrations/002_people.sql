-- names shown as "entered by"
insert into public.people(user_id, display_name) values
  ('036f70ff-1cb3-49d0-9224-1a9ca1c99ab8','Lee'),
  ('a44df6c1-01cc-4ec3-85f1-c6a204d45e6f','Habeeb')
on conflict (user_id) do update set display_name = excluded.display_name;
