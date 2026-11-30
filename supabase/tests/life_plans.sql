-- Run after 202611210003_life_areas_learning.sql and 202611240002_life_plans_wishlist_vision_countdowns.sql
-- ONLY in an isolated database, after creating the two local Auth users below.
-- These users must exist in auth.users because each Life Plans owner_id references auth.users(id).
do $$
begin
  if (select count(*) from auth.users where email in ('life-plans-a@example.com','life-plans-b@example.com')) <> 2 then
    raise exception 'Life Plans SQL test requires isolated Auth fixtures life-plans-a@example.com and life-plans-b@example.com. Create them in the local Supabase Auth dashboard; do not create fixtures in production.';
  end if;
end $$;
begin;
select set_config('cboard.life_plans.user_a',(select id::text from auth.users where email='life-plans-a@example.com'),true);
select set_config('cboard.life_plans.user_b',(select id::text from auth.users where email='life-plans-b@example.com'),true);
select set_config('request.jwt.claim.sub',current_setting('cboard.life_plans.user_a'),true);
set local role authenticated;
do $$
declare item public.wishlist_items; area uuid; plan uuid; seen integer;
begin
  insert into public.wishlist_categories(id,user_id,name) values('cccccccc-cccc-4ccc-8ccc-cccccccccccc',auth.uid(),'Test category');
  insert into public.wishlist_items(id,user_id,title,category_id,estimated_amount,currency) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',auth.uid(),'Test purchase','cccccccc-cccc-4ccc-8ccc-cccccccccccc',25,'GBP') returning * into item;
  if item.title<>'Test purchase' or item.estimated_amount<>25 then raise exception 'Wishlist insert failed.'; end if;
  insert into public.big_goal_plans(id,user_id,title) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',auth.uid(),'Test goal');
  insert into public.life_countdowns(id,user_id,title,target_date,time_zone) values('dddddddd-dddd-4ddd-8ddd-dddddddddddd',auth.uid(),'Test date','2027-01-01','Europe/London');
  insert into public.vision_board_images(id,user_id,storage_path,caption,big_goal_id) values('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',auth.uid(),auth.uid()::text||'/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.jpg','Test vision','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  perform public.reorder_wishlist_items(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid]);
end $$;
select set_config('request.jwt.claim.sub',current_setting('cboard.life_plans.user_b'),true);
do $$
declare rows integer;
begin
 select count(*) into rows from public.wishlist_items where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 if rows<>0 then raise exception 'Other user can read the wishlist item.'; end if;
 update public.wishlist_items set status='purchased' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 if exists(select 1 from public.wishlist_items where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and status='purchased') then raise exception 'Other user changed the Wishlist item.'; end if;
 if exists(select 1 from public.big_goal_plans where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then raise exception 'Other user can read a Big Goal.'; end if;
 update public.big_goal_plans set title='Changed by another user' where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 if exists(select 1 from public.big_goal_plans where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' and title='Changed by another user') then raise exception 'Other user changed a Big Goal.'; end if;
 if exists(select 1 from public.life_countdowns where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd') then raise exception 'Other user can read a Countdown.'; end if;
 update public.life_countdowns set title='Changed by another user' where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 if exists(select 1 from public.life_countdowns where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd' and title='Changed by another user') then raise exception 'Other user changed a Countdown.'; end if;
 if exists(select 1 from public.vision_board_images where id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') then raise exception 'Other user can read a Vision Board image.'; end if;
end $$;
rollback;
