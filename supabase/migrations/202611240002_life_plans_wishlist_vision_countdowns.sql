begin;

create table public.wishlist_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order integer not null default 0 check (sort_order between 0 and 10000),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, name)
);

create table public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  category_id uuid,
  estimated_amount numeric(14,2) check (estimated_amount is null or estimated_amount >= 0),
  currency text not null default 'GBP' check (currency ~ '^[A-Z]{3}$'),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  product_url text not null default '' check (char_length(product_url) <= 2048),
  status text not null default 'wanted' check (status in ('wanted','planning','ready_to_buy','purchased','archived')),
  life_area_id uuid,
  life_item_id uuid,
  finance_goal_id uuid,
  sort_order integer not null default 0 check (sort_order between 0 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (category_id, user_id) references public.wishlist_categories(id,user_id) on delete set null (category_id),
  foreign key (life_area_id, user_id) references public.life_areas(id,user_id),
  foreign key (life_item_id, user_id) references public.life_items(id,user_id)
);

create table public.big_goal_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  target_date date,
  estimated_amount numeric(14,2) check (estimated_amount is null or estimated_amount >= 0),
  currency text not null default 'GBP' check (currency ~ '^[A-Z]{3}$'),
  progress_goal_id uuid,
  finance_goal_id uuid,
  life_area_id uuid,
  life_item_id uuid,
  status text not null default 'active' check (status in ('active','paused','completed','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,user_id),
  foreign key (life_area_id,user_id) references public.life_areas(id,user_id),
  foreign key (life_item_id,user_id) references public.life_items(id,user_id)
);

create table public.big_goal_tasks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  big_goal_id uuid not null,
  task_id uuid not null unique references public.user_tasks(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (big_goal_id,task_id),
  foreign key (big_goal_id,user_id) references public.big_goal_plans(id,user_id) on delete cascade
);

create table public.life_countdowns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  target_date date not null,
  target_time time,
  time_zone text not null default 'UTC' check (char_length(time_zone) between 1 and 80),
  big_goal_id uuid,
  life_area_id uuid,
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,user_id),
  foreign key (big_goal_id,user_id) references public.big_goal_plans(id,user_id),
  foreign key (life_area_id,user_id) references public.life_areas(id,user_id)
);

create table public.vision_board_images (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) <= 300),
  caption text not null default '' check (char_length(caption) <= 240),
  wishlist_item_id uuid,
  big_goal_id uuid,
  sort_order integer not null default 0 check (sort_order between 0 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,user_id),
  foreign key (wishlist_item_id,user_id) references public.wishlist_items(id,user_id),
  foreign key (big_goal_id,user_id) references public.big_goal_plans(id,user_id)
);

create index wishlist_items_owner_status_order_idx on public.wishlist_items(user_id,status,sort_order,created_at desc);
create index big_goal_plans_owner_status_idx on public.big_goal_plans(user_id,status,updated_at desc);
create index big_goal_tasks_owner_goal_idx on public.big_goal_tasks(user_id,big_goal_id,created_at);
create index life_countdowns_owner_due_idx on public.life_countdowns(user_id,status,target_date,target_time);
create index vision_board_images_owner_order_idx on public.vision_board_images(user_id,sort_order,created_at desc);

create or replace function public.cboard_user_owns_finance_goal(p_goal_id uuid)
returns boolean language sql stable security invoker set search_path=public as $$
  select p_goal_id is null or exists (
    select 1 from public.finance_workspaces fw
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(fw.state->'goals')='array' then fw.state->'goals' else '[]'::jsonb end
    ) as goal(value)
    where fw.user_id=auth.uid() and goal.value->>'id'=p_goal_id::text
  );
$$;

alter table public.wishlist_categories enable row level security;
alter table public.wishlist_items enable row level security;
alter table public.big_goal_plans enable row level security;
alter table public.big_goal_tasks enable row level security;
alter table public.life_countdowns enable row level security;
alter table public.vision_board_images enable row level security;

create policy wishlist_categories_owner_all on public.wishlist_categories for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy wishlist_items_owner_all on public.wishlist_items for all to authenticated
using (user_id=auth.uid()) with check (
  user_id=auth.uid()
  and (life_item_id is null or exists (select 1 from public.life_items li where li.id=life_item_id and li.user_id=auth.uid() and (life_area_id is null or li.area_id=life_area_id)))
  and (finance_goal_id is null or public.cboard_user_owns_finance_goal(finance_goal_id))
);
create policy big_goal_plans_owner_all on public.big_goal_plans for all to authenticated
using (user_id=auth.uid()) with check (
  user_id=auth.uid()
  and (progress_goal_id is null or exists (select 1 from public.goals g where g.id=progress_goal_id and g.user_id=auth.uid()))
  and (finance_goal_id is null or public.cboard_user_owns_finance_goal(finance_goal_id))
  and (life_item_id is null or exists (select 1 from public.life_items li where li.id=life_item_id and li.user_id=auth.uid() and (life_area_id is null or li.area_id=life_area_id)))
);
create policy big_goal_tasks_owner_select on public.big_goal_tasks for select to authenticated using (user_id=auth.uid());
create policy big_goal_tasks_owner_insert on public.big_goal_tasks for insert to authenticated with check (
 user_id=auth.uid()
 and exists (select 1 from public.big_goal_plans p where p.id=big_goal_id and p.user_id=auth.uid())
 and exists (select 1 from public.user_tasks t where t.id=task_id and t.user_id=auth.uid() and t.deleted_at is null)
);
create policy big_goal_tasks_owner_delete on public.big_goal_tasks for delete to authenticated using (user_id=auth.uid());
create policy life_countdowns_owner_all on public.life_countdowns for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy vision_board_images_owner_all on public.vision_board_images for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());

grant select,insert,update,delete on public.wishlist_categories to authenticated;
grant select,insert,update,delete on public.wishlist_items to authenticated;
grant select,insert,update,delete on public.big_goal_plans to authenticated;
grant select,insert,delete on public.big_goal_tasks to authenticated;
grant select,insert,update,delete on public.life_countdowns to authenticated;
grant select,insert,update,delete on public.vision_board_images to authenticated;
revoke all on function public.cboard_user_owns_finance_goal(uuid) from public,anon;
grant execute on function public.cboard_user_owns_finance_goal(uuid) to authenticated;

create or replace function public.link_big_goal_task(p_big_goal_id uuid,p_task_id uuid)
returns boolean language plpgsql security invoker set search_path=public as $$
declare actor uuid:=auth.uid(); existing_goal uuid;
begin
  if actor is null then raise exception 'Sign in before linking a milestone.'; end if;
  if not exists(select 1 from public.big_goal_plans p where p.id=p_big_goal_id and p.user_id=actor)
    or not exists(select 1 from public.user_tasks t where t.id=p_task_id and t.user_id=actor and t.deleted_at is null) then
    raise exception 'The Big Goal or task is unavailable.';
  end if;
  select big_goal_id into existing_goal from public.big_goal_tasks where task_id=p_task_id and user_id=actor;
  if found and existing_goal<>p_big_goal_id then raise exception 'This task is already linked to another Big Goal.'; end if;
  insert into public.big_goal_tasks(user_id,big_goal_id,task_id) values(actor,p_big_goal_id,p_task_id) on conflict (big_goal_id,task_id) do nothing;
  return true;
end;
$$;

create or replace function public.list_big_goal_tasks(p_big_goal_id uuid,p_limit integer default 50)
returns table(id uuid,title text,description text,due_at timestamptz,priority text,completed_at timestamptz,updated_at timestamptz)
language sql stable security invoker set search_path=public as $$
  select t.id,t.title,t.description,t.due_at,t.priority,t.completed_at,t.updated_at
  from public.big_goal_tasks l join public.user_tasks t on t.id=l.task_id
  where l.user_id=auth.uid() and l.big_goal_id=p_big_goal_id and t.user_id=auth.uid() and t.deleted_at is null
  order by t.completed_at nulls first,t.due_at nulls last,t.created_at desc,t.id
  limit least(greatest(coalesce(p_limit,50),1),100);
$$;
revoke all on function public.link_big_goal_task(uuid,uuid) from public,anon;
revoke all on function public.list_big_goal_tasks(uuid,integer) from public,anon;
grant execute on function public.link_big_goal_task(uuid,uuid) to authenticated;
grant execute on function public.list_big_goal_tasks(uuid,integer) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('cboard-vision','cboard-vision',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;
create policy cboard_vision_select_own on storage.objects for select to authenticated using (bucket_id='cboard-vision' and (storage.foldername(name))[1]=auth.uid()::text);
create policy cboard_vision_insert_own on storage.objects for insert to authenticated with check (bucket_id='cboard-vision' and (storage.foldername(name))[1]=auth.uid()::text);
create policy cboard_vision_update_own on storage.objects for update to authenticated using (bucket_id='cboard-vision' and (storage.foldername(name))[1]=auth.uid()::text) with check (bucket_id='cboard-vision' and (storage.foldername(name))[1]=auth.uid()::text);
create policy cboard_vision_delete_own on storage.objects for delete to authenticated using (bucket_id='cboard-vision' and (storage.foldername(name))[1]=auth.uid()::text);

create or replace function public.reorder_wishlist_items(p_ids uuid[])
returns boolean language plpgsql security invoker set search_path=public as $$
declare actor uuid:=auth.uid(); item_id uuid; item_order integer:=0;
begin
  if actor is null or coalesce(cardinality(p_ids),0)>100 or (select count(distinct x) from unnest(coalesce(p_ids,'{}'::uuid[])) x)<>cardinality(coalesce(p_ids,'{}'::uuid[])) then raise exception 'Wishlist order is invalid.'; end if;
  if exists(select 1 from unnest(coalesce(p_ids,'{}'::uuid[])) x where not exists(select 1 from public.wishlist_items w where w.id=x and w.user_id=actor)) then raise exception 'A Wishlist item is unavailable.'; end if;
  foreach item_id in array coalesce(p_ids,'{}'::uuid[]) loop update public.wishlist_items set sort_order=item_order,updated_at=now() where id=item_id and user_id=actor; item_order:=item_order+1; end loop;
  return true;
end;
$$;
create or replace function public.reorder_vision_board_images(p_ids uuid[])
returns boolean language plpgsql security invoker set search_path=public as $$
declare actor uuid:=auth.uid(); item_id uuid; item_order integer:=0;
begin
  if actor is null or coalesce(cardinality(p_ids),0)>50 or (select count(distinct x) from unnest(coalesce(p_ids,'{}'::uuid[])) x)<>cardinality(coalesce(p_ids,'{}'::uuid[])) then raise exception 'Vision Board order is invalid.'; end if;
  if exists(select 1 from unnest(coalesce(p_ids,'{}'::uuid[])) x where not exists(select 1 from public.vision_board_images v where v.id=x and v.user_id=actor)) then raise exception 'A Vision Board image is unavailable.'; end if;
  foreach item_id in array coalesce(p_ids,'{}'::uuid[]) loop update public.vision_board_images set sort_order=item_order,updated_at=now() where id=item_id and user_id=actor; item_order:=item_order+1; end loop;
  return true;
end;
$$;
revoke all on function public.reorder_wishlist_items(uuid[]) from public,anon;
revoke all on function public.reorder_vision_board_images(uuid[]) from public,anon;
grant execute on function public.reorder_wishlist_items(uuid[]) to authenticated;
grant execute on function public.reorder_vision_board_images(uuid[]) to authenticated;

commit;
