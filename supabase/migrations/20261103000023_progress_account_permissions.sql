

begin;
grant usage on schema public to authenticated;
grant select (id, fecha_nacimiento) on public.profiles to authenticated;
grant update (fecha_nacimiento) on public.profiles to authenticated;

commit;
