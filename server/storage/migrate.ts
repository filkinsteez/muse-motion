import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { neon } from '@neondatabase/serverless';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(HERE, 'schema.sql');

export interface SqlExecutor {
  query(text: string, params?: unknown[]): Promise<unknown>;
}

/** Splits schema.sql into individual executable statements, stripping comments and blanks. */
export function splitSqlStatements(sqlText: string): string[] {
  return sqlText
    .split(';')
    .map((chunk) =>
      chunk
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim(),
    )
    .filter(Boolean);
}

/** Applies server/storage/schema.sql idempotently against the configured Postgres database. */
export async function applyCloudSchema(databaseUrl = process.env.DATABASE_URL): Promise<number> {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set. Run `vercel integration add neon` and `vercel env pull .env.local --yes`.');
  }
  const sql = neon(databaseUrl);
  const raw = await fs.readFile(SCHEMA_PATH, 'utf8');
  const statements = splitSqlStatements(raw);
  for (const statement of statements) {
    await sql.query(statement);
  }
  return statements.length;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  dotenv.config({ path: path.resolve(HERE, '..', '..', '.env.local') });
  applyCloudSchema()
    .then((count) => {
      console.log(`[db:migrate] Applied ${count} schema statements successfully.`);
    })
    .catch((err: unknown) => {
      console.error(`[db:migrate] Failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
