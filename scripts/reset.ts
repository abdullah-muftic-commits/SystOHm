/* Drops and recreates the application schema (development / demo only). */
import postgres from 'postgres';
import { loadEnv } from './env';
import { migrate } from './migrate';
loadEnv();
const url = process.argv[2] || process.env.DATABASE_URL!;
if (process.env.NODE_ENV === 'production' && process.env.ALLOW_RESET !== 'yes') throw new Error('Refusing to reset in production');
const sql = postgres(url, { max: 1, onnotice: () => {} });
await sql.unsafe(`drop schema if exists public cascade; drop schema if exists app cascade; create schema public; grant all on schema public to public;`);
await sql.end();
await migrate(url);
console.log('database reset');
