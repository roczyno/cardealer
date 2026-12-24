-- Every Payment is in the Platform Currency (GHS); the API types it so.
ALTER TABLE "payments" ADD CONSTRAINT "payments_platform_currency" CHECK ("currency" = 'GHS');
