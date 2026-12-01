-- Permisos consolidados para el panel administrativo y de recepción.
-- No repetir permisos ya concedidos en la migración 000026.

GRANT SELECT, INSERT ON public.payments TO authenticated;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;

GRANT SELECT ON public.plans TO anon;
GRANT SELECT ON public.plans TO authenticated;
GRANT INSERT, UPDATE ON public.plans TO authenticated;

GRANT UPDATE ON public.bookings TO authenticated;

GRANT SELECT, INSERT ON public.gym_attendance TO authenticated;

GRANT SELECT, INSERT, UPDATE ON public.cash_register_sessions TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pos_products TO authenticated;

GRANT SELECT ON public.pos_sale_items TO authenticated;

GRANT SELECT, UPDATE ON public.gym_settings TO authenticated;
