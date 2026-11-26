-- 狼人杀联网版：数据库结构
-- 用法：Supabase 控制台 → SQL Editor → New query → 粘贴整个文件 → Run。可以重复运行。

-- 1) 公开状态：房间码、座位、阶段、生死、公告。所有登录用户（包括匿名）可读，前端不能写。
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  host uuid not null,
  pub jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists rooms_code_key on public.rooms (code);

-- 2) 秘密状态：所有人的身份、夜间操作、日志。前端完全读不到，只有 Edge Function（服务端密钥）能读写。
create table if not exists public.room_secrets (
  room_id uuid primary key references public.rooms (id) on delete cascade,
  state jsonb not null,
  ver integer not null default 0
);

-- 3) 个人视图：每位玩家一行，只能被本人读到（自己的身份、狼队友、当前操作、查验结果）。
create table if not exists public.player_views (
  room_id uuid not null references public.rooms (id) on delete cascade,
  uid uuid not null,
  data jsonb not null,
  primary key (room_id, uid)
);

alter table public.rooms enable row level security;
alter table public.room_secrets enable row level security;
alter table public.player_views enable row level security;

drop policy if exists rooms_read on public.rooms;
create policy rooms_read on public.rooms for select to authenticated using (true);

drop policy if exists views_read_own on public.player_views;
create policy views_read_own on public.player_views for select to authenticated using (uid = (select auth.uid()));

-- room_secrets 故意不建任何 policy：开了 RLS 又没有 policy = 前端一行都读不到。
revoke all on public.room_secrets from anon, authenticated;
revoke insert, update, delete, truncate on public.rooms, public.player_views from anon, authenticated;
revoke all on public.rooms, public.player_views from anon;

-- Realtime：房间公开状态和自己的视图有变化时推送到手机（推送同样遵守上面的 RLS）。
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms') then
    alter publication supabase_realtime add table public.rooms;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'player_views') then
    alter publication supabase_realtime add table public.player_views;
  end if;
end $$;

-- 建房（只给 Edge Function 用）。顺手清理 2 天没动过的旧房间。
create or replace function public.ww_create(p_code text, p_host uuid, p_state jsonb, p_pub jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  delete from rooms where updated_at < now() - interval '2 days';
  delete from rooms where code = p_code and updated_at < now() - interval '6 hours';
  insert into rooms (code, host, pub) values (p_code, p_host, p_pub) returning id into rid;
  insert into room_secrets (room_id, state) values (rid, p_state);
  return rid;
end $$;

-- 保存一次操作（只给 Edge Function 用）。ver 不对说明有人同时操作，返回 false 让函数重试。
-- 公开状态和个人视图只在内容真的变了时才写，避免无关的推送泄露“有人在行动”。
create or replace function public.ww_commit(p_room uuid, p_ver integer, p_state jsonb, p_pub jsonb, p_views jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update room_secrets set state = p_state, ver = ver + 1 where room_id = p_room and ver = p_ver;
  if not found then return false; end if;
  update rooms set pub = p_pub, updated_at = now() where id = p_room and pub is distinct from p_pub;
  delete from player_views where room_id = p_room and not (p_views ? uid::text);
  insert into player_views (room_id, uid, data)
    select p_room, e.key::uuid, e.value from jsonb_each(p_views) e
  on conflict (room_id, uid) do update set data = excluded.data
    where player_views.data is distinct from excluded.data;
  return true;
end $$;

revoke execute on function public.ww_create(text, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.ww_commit(uuid, integer, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ww_create(text, uuid, jsonb, jsonb) to service_role;
grant execute on function public.ww_commit(uuid, integer, jsonb, jsonb, jsonb) to service_role;
