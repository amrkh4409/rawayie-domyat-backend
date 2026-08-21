process.env.STORAGE_PROVIDER = 'local';
process.env.STORAGE_PUBLIC_BASE_URL = 'http://127.0.0.1:3000/uploads';
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://e2e:test@localhost:5432/e2e';
process.env.DIRECT_URL = 'postgresql://e2e:test@localhost:5432/e2e';
process.env.JWT_ACCESS_SECRET = 'test';
process.env.JWT_REFRESH_SECRET = 'test';
process.env.JWT_EMAIL_VERIFY_SECRET = 'test';
process.env.JWT_PASSWORD_RESET_SECRET = 'test';
process.env.CORS_ORIGIN = 'http://localhost:3000';

import { validate } from '../src/config/env.validation';

try {
  const result = validate(process.env);
  console.log('Validation passed');
  console.log('STORAGE_PROVIDER:', result.STORAGE_PROVIDER);
  console.log('STORAGE_PUBLIC_BASE_URL:', result.STORAGE_PUBLIC_BASE_URL);
} catch (e: any) {
  console.error('Validation failed:', e.message);
}
