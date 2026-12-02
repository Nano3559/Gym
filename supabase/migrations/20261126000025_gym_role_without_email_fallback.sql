












begin;




update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                           || jsonb_build_object('gym_role', 'admin')
 where lower(email) = 'admin@ironforge.com'
   and raw_app_meta_data ->> 'gym_role' is null;

update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                           || jsonb_build_object('gym_role', 'reception')
 where lower(email) = 'recepcion@ironforge.com'
   and raw_app_meta_data ->> 'gym_role' is null;

do $$
declare
  v_account record;
begin
  for v_account in
    select * from (values ('admin@ironforge.com', 'admin'), ('recepcion@ironforge.com', 'reception'))
      as t(email, expected_role)
  loop
    if not exists (select 1 from auth.users where lower(email) = v_account.email) then
      raise warning 'La cuenta % no existe en este proyecto; no se le asignó rol.', v_account.email;
    elsif not exists (
      select 1 from auth.users
       where lower(email) = v_account.email
         and raw_app_meta_data ->> 'gym_role' is not null
    ) then
      raise exception 'La cuenta % sigue sin gym_role; se aborta para no dejarla sin acceso.', v_account.email;
    end if;
  end loop;
end $$;


create or replace function public.current_gym_role()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'gym_role', 'member');
$$;




do $$
begin
  if (select count(*) from pg_policies
       where schemaname = 'public'
         and policyname in (
           'Staff lee catálogo POS por rol', 'Admin gestiona catálogo POS por rol',
           'Staff lee ventas POS por rol', 'Staff lee detalle POS por rol',
           'Staff lee gastos por rol', 'Staff registra gastos por rol')) <> 6 then
    raise exception 'Faltan las políticas POS por rol; no se eliminan las heredadas.';
  end if;
end $$;

drop policy if exists "Staff puede leer productos POS" on public.pos_products;
drop policy if exists "Admin gestiona productos POS" on public.pos_products;
drop policy if exists "Staff puede leer ventas POS" on public.pos_sales;
drop policy if exists "Staff puede leer detalle de ventas POS" on public.pos_sale_items;
drop policy if exists "Staff puede leer gastos operativos" on public.operating_expenses;
drop policy if exists "Staff puede registrar gastos operativos" on public.operating_expenses;


create or replace function public.register_pos_sale(
  p_payment_method text,
  p_items jsonb
)
returns public.pos_sales
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.pos_sales;
  v_item jsonb;
  v_product public.pos_products;
  v_quantity integer;
  v_total numeric(12, 2) := 0;
begin
  if auth.uid() is null
     or public.current_gym_role() not in ('admin', 'reception') then
    raise exception 'Solo recepción o administración puede registrar ventas';
  end if;
  if p_payment_method not in ('qr', 'efectivo', 'transferencia', 'tarjeta', 'yape_plin') then
    raise exception 'Método de pago no válido';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta debe incluir al menos un producto';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item -> 'quantity') <> 'number'
       or (v_item ->> 'quantity') !~ '^[0-9]+$' then
      raise exception 'La cantidad de cada producto debe ser un entero positivo';
    end if;
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity < 1 then
      raise exception 'La cantidad de cada producto debe ser un entero positivo';
    end if;
    select * into v_product
      from public.pos_products
     where id = (v_item ->> 'product_id')::uuid
       and activo = true
     for update;
    if not found then
      raise exception 'Uno de los productos no existe o está inactivo';
    end if;
    if v_product.stock < v_quantity then
      raise exception 'Stock insuficiente para el producto %', v_product.nombre;
    end if;
    v_total := v_total + (v_product.precio * v_quantity);
  end loop;

  insert into public.pos_sales (cashier_id, metodo_pago, total)
  values (auth.uid(), p_payment_method, v_total)
  returning * into v_sale;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::integer;
    select * into v_product
      from public.pos_products
     where id = (v_item ->> 'product_id')::uuid
       and activo = true;
    insert into public.pos_sale_items (
      sale_id, product_id, product_name, unit_price, quantity, line_total
    )
    values (
      v_sale.id, v_product.id, v_product.nombre, v_product.precio,
      v_quantity, v_product.precio * v_quantity
    );
    update public.pos_products
       set stock = stock - v_quantity,
           updated_at = now()
     where id = v_product.id;
  end loop;

  return v_sale;
end;
$$;

revoke all on function public.register_pos_sale(text, jsonb) from anon;
revoke all on function public.register_pos_sale(text, jsonb) from public;
grant execute on function public.register_pos_sale(text, jsonb) to authenticated;

commit;
