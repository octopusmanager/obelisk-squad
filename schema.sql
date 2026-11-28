create extension if not exists pgcrypto;
create table users(id uuid primary key default gen_random_uuid(), tg_id bigint unique not null, tg_username text, nick text unique not null, pass_hash text not null, role text not null default 'user' check (role in ('user','helper','mod','owner')), fail_count int not null default 0, locked_until timestamptz, created_at timestamptz default now());
create table requests(id uuid primary key default gen_random_uuid(), tg_id bigint not null, tg_username text, nick text not null, pass_hash text not null, status text not null default 'pending' check (status in ('pending','approved','rejected','replaced')), created_at timestamptz default now());
create table bot_state(tg_id bigint primary key, step text not null, nick text);
create table tickets(id uuid primary key default gen_random_uuid(), user_id uuid references users(id) on delete cascade, author_nick text not null, text text not null, reply text, replied_by text, created_at timestamptz default now(), replied_at timestamptz);
alter table users enable row level security;
alter table requests enable row level security;
alter table bot_state enable row level security;
alter table tickets enable row level security;
