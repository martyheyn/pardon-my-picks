// Prisma CLI config (generate, migrate diff, studio). Prisma 7 doesn't read .env itself, so dotenv
// loads it here. The app doesn't use this file - src/lib/server/prisma.ts reads DATABASE_URL
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
	schema: 'prisma/schema.prisma',
	datasource: {
		// not env('DATABASE_URL'): that throws whenever the var is unset, and every CLI command loads
		// this file - including the postinstall `prisma generate`, which runs where there's no db
		// (fresh installs, Vercel builds). Commands that do need the db fail with "Connection url is
		// empty" instead
		url: process.env.DATABASE_URL ?? ''
	}
});
