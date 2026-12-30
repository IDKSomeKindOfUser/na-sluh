import { mkdir } from "node:fs/promises";
import { closeDatabase, databaseTarget, isServerAddress, openTargetDatabase } from "@/db/client";

// Файл запускается tsx без "type": "module", поэтому без await на верхнем уровне.
async function main() {
  const target = databaseTarget();
  if (!isServerAddress(target)) await mkdir(".data", { recursive: true });
  await closeDatabase(await openTargetDatabase(target, { migrate: true }));
  console.log("Database is up to date");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
