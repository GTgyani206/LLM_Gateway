process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://gateway:gateway@localhost:5432/llm_gateway_test';
process.env.REDIS_URL = 'redis://localhost:6379';
process.env.JWT_SECRET =
  '00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';
process.env.JWT_EXPIRY = '30d';
process.env.ENCRYPTION_MASTER_KEY =
  '0000000000000000000000000000000000000000000000000000000000000000';
process.env.ADMIN_SECRET = '0000000000000000000000000000000000000000000000000000000000000000';
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = 'sb_publishable_test_key';
process.env.SUPABASE_AUTH_CALLBACK_URL = 'http://localhost:3000/api/auth/callback';
process.env.SUPABASE_AUTH_SUCCESS_REDIRECT_URL = 'http://localhost:3000/';
process.env.SUPABASE_PASSWORD_RESET_REDIRECT_URL = 'http://localhost:3000/api/auth/reset-password';
process.env.MAX_RETRY_ATTEMPTS = '3';
process.env.REQUEST_TIMEOUT_MS = '30000';
process.env.HEALTH_CHECK_INTERVAL_MS = '60000';
process.env.DEFAULT_RATE_LIMIT_RPM = '100';
process.env.RATE_LIMIT_COOLDOWN_SECONDS = '60';
process.env.ALLOWED_ORIGINS = '*';
process.env.DODO_API_KEY = 'test_dodo_api_key';
process.env.DODO_WEBHOOK_SECRET = 'whsec_test';
process.env.DODO_PRICE_BUILDER_MONTHLY = 'prod_builder_monthly';
process.env.DODO_PRICE_SCALE_MONTHLY = 'prod_scale_monthly';
process.env.DODO_PRICE_ENTERPRISE_MONTHLY = 'prod_enterprise_monthly';
