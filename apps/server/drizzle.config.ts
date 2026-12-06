import { defineConfig } from 'drizzle-kit';

/** The config of `drizzle-kit generate`: the schema of the tables, and the folder of the SQL. */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
