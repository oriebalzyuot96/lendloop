import { defineApp } from "convex/server";
import { v } from "convex/values";

// Declared here so a deploy fails early when one of them is missing.
const app = defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    N8N_WEBHOOK_URL: v.string(),
    // One secret per direction: leaking one does not let anyone forge the other.
    LENDLOOP_TO_N8N_SECRET: v.string(),
    N8N_TO_LENDLOOP_SECRET: v.string(),
  },
});

export default app;
