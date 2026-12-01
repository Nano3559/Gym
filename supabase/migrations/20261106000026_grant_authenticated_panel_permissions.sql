-- Permisos de lectura y operación para el panel autenticado.

GRANT SELECT ON public.memberships TO authenticated;

GRANT SELECT ON public.classes TO authenticated;
GRANT SELECT ON public.classes TO anon;

GRANT SELECT ON public.pos_sales TO authenticated;

GRANT SELECT, INSERT
ON public.operating_expenses TO authenticated;

GRANT SELECT ON public.staff_accounts TO authenticated;

-- Permiso explícito para evaluar las políticas RLS
-- que utilizan la función current_gym_role().
GRANT EXECUTE
ON FUNCTION public.current_gym_role()
TO authenticated;
