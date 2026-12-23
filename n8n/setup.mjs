// Runs once, before n8n starts. It stores the secrets from the environment as
// n8n credentials (encrypted), then imports and publishes the workflows.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const WORKFLOWS = "/lendloop/workflows";
const CREDENTIALS = "/tmp/credentials.json";
const n8n = (...args) => execFileSync("n8n", args, { stdio: "inherit" });

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const credentials = [
  {
    id: "lendloopToN8n001",
    name: "LendLoop to n8n secret",
    type: "crypto",
    data: { hmacSecret: required("LENDLOOP_TO_N8N_SECRET") },
  },
  {
    id: "n8nToLendloop001",
    name: "n8n to LendLoop secret",
    type: "crypto",
    data: { hmacSecret: required("N8N_TO_LENDLOOP_SECRET") },
  },
  {
    // The test mailbox. Change it in n8n to send real email.
    id: "lendloopSmtp0001",
    name: "LendLoop mail",
    type: "smtp",
    data: { host: "mailpit", port: 1025, secure: false, disableStartTls: true },
  },
];

try {
  writeFileSync(CREDENTIALS, JSON.stringify(credentials), { mode: 0o600 });
  n8n("import:credentials", `--input=${CREDENTIALS}`);
} finally {
  rmSync(CREDENTIALS, { force: true });
}

n8n("import:workflow", "--separate", `--input=${WORKFLOWS}`);
for (const file of readdirSync(WORKFLOWS)) {
  const { id } = JSON.parse(readFileSync(`${WORKFLOWS}/${file}`, "utf8"));
  n8n("publish:workflow", `--id=${id}`);
}
