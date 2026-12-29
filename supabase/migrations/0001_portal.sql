-- Kerala Blog Express portal: documents, members and access rules.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'viewer' check (role in ('viewer','editor','admin')),
  created_at timestamptz not null default now()
);
create table public.docs (
  path text primary key check (path ~ '^(editions|rows|contacts)/[A-Za-z0-9_.~:@+-]{1,200}$'),
  coll text generated always as (split_part(path, '/', 1)) stored,
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 1000000),
  updated_at timestamptz not null default now()
);
create index docs_coll on public.docs (coll);

create function private.my_role() returns text language sql stable security definer set search_path = '' as
$$ select role from public.members where user_id = (select auth.uid()) $$;
revoke all on function private.my_role() from public, anon;
grant execute on function private.my_role() to authenticated;

alter table public.members enable row level security;
alter table public.docs enable row level security;
revoke all on public.members, public.docs from anon, authenticated;
grant select on public.members to authenticated;
grant select, insert, delete on public.docs to authenticated;
grant update (path, data, updated_at) on public.docs to authenticated;

create policy members_read on public.members for select to authenticated
  using (user_id = (select auth.uid()) or (select private.my_role()) = 'admin');
-- Viewers read everything except contacts (phone numbers). Editors and admins write.
create policy docs_read on public.docs for select to authenticated
  using ((select private.my_role()) in ('editor','admin') or (coll <> 'contacts' and (select private.my_role()) = 'viewer'));
create policy docs_insert on public.docs for insert to authenticated with check ((select private.my_role()) in ('editor','admin'));
create policy docs_update on public.docs for update to authenticated
  using ((select private.my_role()) in ('editor','admin')) with check ((select private.my_role()) in ('editor','admin'));
create policy docs_delete on public.docs for delete to authenticated using ((select private.my_role()) = 'admin');

-- Recursive merge, so two people editing different items in one document do not overwrite each other.
create function private.jmerge(a jsonb, b jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb;
begin
  for k, v in select * from jsonb_each(b) loop
    a := jsonb_set(a, array[k], case when jsonb_typeof(v) = 'object' and jsonb_typeof(a->k) = 'object' then private.jmerge(a->k, v) else v end, true);
  end loop;
  return a;
end $$;
revoke all on function private.jmerge(jsonb, jsonb) from public, anon;
grant execute on function private.jmerge(jsonb, jsonb) to authenticated;

create function public.merge_doc(p text, patch jsonb) returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.docs set data = private.jmerge(data, patch), updated_at = now() where path = p;
  if not found then raise exception 'not found or not allowed' using errcode = '42501'; end if;
end $$;
revoke all on function public.merge_doc(text, jsonb) from public, anon;
grant execute on function public.merge_doc(text, jsonb) to authenticated;

-- The first account an owner adds in the Supabase dashboard becomes the admin.
-- Self sign-ups (which have a confirmation mail) never qualify.
create function private.first_admin() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null and new.confirmation_sent_at is null and new.email is not null
     and new.raw_app_meta_data->>'provider' = 'email' then
    lock table public.members in share row exclusive mode;
    if not exists (select 1 from public.members) then
      insert into public.members (user_id, email, role) values (new.id, new.email, 'admin');
    end if;
  end if;
  return new;
end $$;
revoke all on function private.first_admin() from public, anon, authenticated;
create trigger portal_first_admin after insert or update of email_confirmed_at on auth.users
  for each row execute function private.first_admin();

grant all on public.members, public.docs to service_role;
alter publication supabase_realtime add table public.docs;
