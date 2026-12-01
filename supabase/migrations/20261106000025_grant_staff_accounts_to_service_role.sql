-- Permisos mínimos para el inicializador de cuentas del personal.
GRANT SELECT, INSERT
ON TABLE public.staff_accounts
TO service_role;
