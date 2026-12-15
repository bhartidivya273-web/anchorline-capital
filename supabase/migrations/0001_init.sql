-- Forward-only. All tables RLS-enabled with no policies: only the service role (Edge Functions) can touch them.
create table config_state (id int primary key default 1, hash text not null, config jsonb not null, frozen_at timestamptz not null default now(), check (id = 1));
create table policy_versions (v serial primary key, policy jsonb not null, patch jsonb, email_message_id text, note text, created_at timestamptz not null default now());
create table job_runs (key text primary key, status text not null default 'done', detail jsonb, ts timestamptz not null default now());
create table events (id bigserial primary key, source text not null, ext_id text not null, headline text not null, summary text, url text, symbols text[] not null default '{}', published_at timestamptz not null, raw jsonb, created_at timestamptz not null default now(), unique (source, ext_id));
create table decisions (
  id uuid primary key default gen_random_uuid(), event_id bigint references events(id), session_date date not null, symbol text, stage text not null,
  status text not null, first_gate text, reason text, catalyst text, score int, score_parts jsonb, tier text, verdict text, thesis text, evidence jsonb, created_at timestamptz not null default now());
create index on decisions (session_date, status);
create table trades (
  decision_id uuid primary key references decisions(id), symbol text not null, qty int not null, entry_session date not null, entry_order_id text, entry_price numeric, entry_time timestamptz,
  stop_price numeric, tp_price numeric, protect_order_id text, protected_at timestamptz, status text not null default 'pending', exit_reason text, exit_price numeric, exit_time timestamptz,
  pnl numeric, ret_pct numeric, source text, catalyst text, tier text, thesis text, evidence_url text, sector text, stop_pct numeric, created_at timestamptz not null default now());
create table source_stats (source text not null, catalyst text not null, a numeric not null default 3.3, b numeric not null default 2.7, n int not null default 0, primary key (source, catalyst));
create table llm_calls (id bigserial primary key, ts timestamptz not null default now(), session_date date, purpose text, model text, in_tokens int, out_tokens int, cost_usd numeric not null default 0, price_verified boolean, status text);
create table emails (message_id text primary key, received_at timestamptz not null default now(), from_addr text, subject text, body text, auth_results text, role text, transport text, decisions jsonb, ack_sent boolean not null default false, note text);
create table outbox (id bigserial primary key, kind text not null, key text unique, to_addr text not null, subject text not null, text_body text not null, html_body text, status text not null default 'pending', attempts int not null default 0, last_error text, created_at timestamptz not null default now(), sent_at timestamptz);
create table reports (session_date date primary key, created_at timestamptz not null default now(), subject text, text_body text, html_body text, sent_at timestamptz);
create table cycle_log (id bigserial primary key, ts timestamptz not null default now(), kind text not null, summary jsonb);
create table nav_snapshots (ts timestamptz primary key default now(), nav numeric not null, cash numeric not null, positions jsonb);
create table view_tokens (token text primary key default encode(gen_random_bytes(18), 'hex'), view text not null check (view in ('karthik','family','anand')), family_id text);
create table heartbeat (id int primary key default 1, ts timestamptz not null default now(), note text, check (id = 1));
create table freshness (source text primary key, last_ok timestamptz, last_error text, last_error_at timestamptz, backoff_until timestamptz);
do $$ declare t text; begin for t in select tablename from pg_tables where schemaname='public' loop execute format('alter table public.%I enable row level security', t); end loop; end $$;
insert into view_tokens (view, family_id) values ('karthik', null), ('family', 'family-07'), ('anand', null);
create table kv (key text primary key, value jsonb not null, ts timestamptz not null default now());
alter table kv enable row level security;
