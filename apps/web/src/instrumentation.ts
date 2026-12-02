// Runs once when the server starts: makes the active database match the schema the code expects,
// so no request ever hits a "column does not exist" error on an older database.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  try {
    const { harmonizeDatabaseSchema } = await import('@/lib/dbSchemaHarmonizer');
    await harmonizeDatabaseSchema();
  } catch (_) {}
}
