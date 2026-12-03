// define prisma client
// SvelteKit hot reloads on all changes and we do want to create new Prisma Client on every reload
import { PrismaPg } from '@prisma/adapter-pg';
import { env } from '$env/dynamic/private';
import { PrismaClient } from '$lib/generated/prisma/client';
import { databaseSchema, UTC_SESSION_OPTIONS } from '$lib/utils/helpers';

// Prisma 7 talks to Postgres through the pg driver and doesn't read .env itself. $env/dynamic
// rather than process.env: Vite loads .env into SvelteKit's env in dev but not into process.env,
// and on Vercel it reads the real environment at runtime
const createPrismaClient = () =>
	new PrismaClient({
		adapter: new PrismaPg(
			{
				connectionString: env.DATABASE_URL,
				// pg's pool defaults to no connect timeout and drops idle connections after 10s - these
				// match what Prisma 6's engine did (5s connect_timeout, 300s idle lifetime)
				connectionTimeoutMillis: 5_000,
				idleTimeoutMillis: 300_000,
				// the adapter assumes UTC sessions - see UTC_SESSION_OPTIONS
				options: UTC_SESSION_OPTIONS
			},
			{ schema: databaseSchema(env.DATABASE_URL) }
		)
	});

const prisma = globalThis.prisma || createPrismaClient();
// { log: ['query'] })

// if in development, set global.prisma to the newly created Prisma Client
if (process.env.NODE_ENV === 'development') globalThis.prisma = prisma;

export { prisma };
