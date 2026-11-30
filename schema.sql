create extension if not exists pgcrypto;

-- Если таблица users уже существовала, снимаем ограничение NOT NULL с tg_id:
alter table if exists users alter column tg_id drop not null;
alter table if exists users add column if not exists is_banned boolean not null default false;
alter table if exists users add column if not exists ban_reason text;

-- Пользователи
create table if not exists users(
  id uuid primary key default gen_random_uuid(),
  tg_id bigint unique,
  tg_username text,
  nick text unique not null,
  pass_hash text not null,
  role text not null default 'user' check (role in ('user','helper','mod','owner')),
  fail_count int not null default 0,
  locked_until timestamptz,
  is_banned boolean not null default false,
  ban_reason text,
  created_at timestamptz default now()
);

-- Заявки через бота (для совместимости)
create table if not exists requests(
  id uuid primary key default gen_random_uuid(),
  tg_id bigint not null,
  tg_username text,
  nick text not null,
  pass_hash text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','replaced')),
  created_at timestamptz default now()
);

-- Состояние бота
create table if not exists bot_state(
  tg_id bigint primary key,
  step text not null,
  nick text
);

-- Тикеты
create table if not exists tickets(
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  author_nick text not null,
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz default now(),
  closed_at timestamptz
);
alter table if exists tickets add column if not exists author_nick text;
alter table if exists tickets add column if not exists status text not null default 'open';
alter table if exists tickets add column if not exists closed_at timestamptz;
do $$ begin
  if exists (select 1 from information_schema.columns where table_name='tickets' and column_name='text') then
    alter table tickets alter column text drop not null;
  end if;
end $$;

-- Сообщения внутри тикета (чат)
create table if not exists ticket_messages(
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid references tickets(id) on delete cascade,
  sender_id uuid references users(id) on delete set null,
  sender_nick text not null,
  sender_role text not null,
  text text not null,
  created_at timestamptz default now()
);

-- Токены доступа для хелперов
create table if not exists helper_tokens(
  id uuid primary key default gen_random_uuid(),
  nick text not null,
  token text not null unique,
  is_active boolean not null default true,
  revoked boolean not null default false,
  created_at timestamptz default now(),
  revoked_at timestamptz
);
alter table if exists helper_tokens add column if not exists is_active boolean not null default true;
alter table if exists helper_tokens add column if not exists revoked boolean not null default false;
alter table if exists helper_tokens add column if not exists created_at timestamptz default now();
alter table if exists helper_tokens add column if not exists revoked_at timestamptz;

-- Товары пользователей в Маркете
create table if not exists market_items(
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  seller_nick text not null,
  title text not null,
  description text not null,
  price text not null,
  contact text not null,
  tag text not null default 'Утилиты',
  image_url text,
  views_count int not null default 0,
  sales_count int not null default 0,
  total_earned numeric not null default 0,
  created_at timestamptz default now()
);
alter table if exists market_items add column if not exists image_url text;
alter table if exists market_items add column if not exists views_count int not null default 0;
alter table if exists market_items add column if not exists sales_count int not null default 0;
alter table if exists market_items add column if not exists total_earned numeric not null default 0;

-- Инструменты в разделе Tools
create table if not exists custom_tools(
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  author_nick text not null,
  title text not null,
  description text not null,
  link text not null,
  tag text not null default 'Утилита',
  created_at timestamptz default now()
);

alter table users enable row level security;
alter table requests enable row level security;
alter table bot_state enable row level security;
alter table tickets enable row level security;
alter table ticket_messages enable row level security;
alter table helper_tokens enable row level security;
alter table market_items enable row level security;
alter table custom_tools enable row level security;
