-- NULL inherits the part note. Empty text deliberately suppresses it.
ALTER TABLE public.shipment_parts ADD COLUMN IF NOT EXISTS delivery_note text;
NOTIFY pgrst, 'reload schema';
