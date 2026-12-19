-- Additive migration: Add optional phone number columns to leads and handoff_requests.
-- Nullable by default so existing records and clients without phone stay valid.

BEGIN;

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS phone text;

ALTER TABLE public.handoff_requests
  ADD COLUMN IF NOT EXISTS customer_phone text;

COMMIT;
