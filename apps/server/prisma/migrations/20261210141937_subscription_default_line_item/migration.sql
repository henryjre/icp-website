-- Prices set before line items existed get one default line covering the whole amount.
-- Invoices are left alone: an issued invoice keeps the wording it was issued with.
UPDATE "SubscriptionConfig"
SET "items" = jsonb_build_array(jsonb_build_object('label', 'Annual Website Maintenance and Hosting', 'amountCents', "amountCents"))
WHERE "items" IS NULL;
