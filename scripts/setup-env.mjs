// Creates .env.backend with fresh secrets. It never replaces an existing file.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const FILE = ".env.backend";
if (existsSync(FILE)) {
  console.log(`${FILE} already exists, nothing changed.`);
} else {
  const env = readFileSync(".env.backend.example", "utf8").replace(
    /^(\w+_SECRET)=$/gm,
    (_, name) => `${name}=${randomBytes(32).toString("hex")}`,
  );
  writeFileSync(FILE, env, { mode: 0o600 });
  console.log(`Created ${FILE}. Now set CLERK_JWT_ISSUER_DOMAIN in it.`);
}
