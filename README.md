# LendLoop

A neighborhood tool-lending board. Neighbors list tools, ask to borrow them for a
range of dates, and get emails when something changes or a tool is overdue.

**Stack:** Next.js (App Router), TypeScript, custom SCSS modules, Clerk, Convex, n8n.

## What it does

| Who     | Can                                                                                                                           |
| ------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Visitor | See the name and category of available tools                                                                                  |
| User    | List, edit and remove their own tools; request a tool; approve or decline requests for their tools; mark their tools returned |
| Admin   | Also remove any listing, see all loans, mark trusted lenders, see and retry failed messages                                   |

## Run it locally

You need Node.js 22+, Docker, and a free [Clerk](https://clerk.com) app. A Convex
account is optional, because Convex can run on your computer.

1. **Install and create the secrets.** This writes `.env.backend`.

   ```sh
   npm install
   npm run setup
   ```

2. **Set up Clerk.**
   - Turn on the [Convex integration](https://dashboard.clerk.com/apps/setup/convex)
     and copy the Frontend API URL into `CLERK_JWT_ISSUER_DOMAIN` in `.env.backend`.
   - Under **Sessions > Customize session token**, add the two claims LendLoop reads:

     ```json
     {
       "name": "{{user.full_name}}",
       "email": "{{user.primary_email_address}}"
     }
     ```

   - Copy the two API keys into `.env.local`, as shown in `.env.example`.

3. **Start Convex** and choose to run it locally. The first run stops and asks for
   environment variables. Set them, then start it again and leave it running.

   ```sh
   npm run backend
   npx convex env set --from-file .env.backend
   npm run backend
   ```

4. **Start n8n and the test mailbox.** This also stores the secrets as n8n
   credentials, then imports and publishes the workflows.

   ```sh
   npm run automation
   ```

5. **Start the site.**

   ```sh
   npm run dev
   ```

|                                                  |                       |
| ------------------------------------------------ | --------------------- |
| Site                                             | http://localhost:3000 |
| Emails that were sent                            | http://localhost:8025 |
| n8n editor (create a local owner on first visit) | http://localhost:5678 |

**Make yourself an admin** after signing in once:

```sh
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

If you use a cloud Convex deployment, it can't reach n8n on your computer. Give n8n
a public address, set `N8N_WEBHOOK_URL` to it, and change the "LendLoop address"
node in the two workflows that call LendLoop.

### Environment variables

| Name                                                    | Used by     | Purpose                  |
| ------------------------------------------------------- | ----------- | ------------------------ |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Next.js     | Clerk sign-in            |
| `NEXT_PUBLIC_CONVEX_URL`                                | Next.js     | Written by Convex        |
| `CLERK_JWT_ISSUER_DOMAIN`                               | Convex      | Which Clerk app to trust |
| `N8N_WEBHOOK_URL`                                       | Convex      | Where loan events go     |
| `LENDLOOP_TO_N8N_SECRET`                                | Convex, n8n | Signs events sent to n8n |
| `N8N_TO_LENDLOOP_SECRET`                                | Convex, n8n | Signs calls made by n8n  |

### Checks

```sh
npm test
npm run typecheck
npm run lint
```

## Architecture

```
Browser ── Next.js + Clerk
   │
   │ Clerk token
   ▼
Convex ── loan changes + a row in "notifications" (one transaction)
   │  ▲
   │  │ signed: list overdue loans, save reminder status, report failures
   ▼  │
  n8n ── email
   ▲
   └── signed: loan events
```

- `convex/`: schema, permissions, loan rules and the endpoints n8n calls.
  `convex/lib/auth.ts` has the permission checks, `convex/lib/signature.ts` the signing.
- `components/` and `app/`: the site. Each component has its own SCSS module, and
  shared values live in `styles/_tokens.scss`.
- `n8n/workflows/`: the exported workflows. `n8n/setup.mjs` loads them.

### Workflows

1. **Loan notifications.** Convex calls a webhook when a loan is requested, approved,
   declined, cancelled or returned. n8n checks the signature, emails the right person
   and answers 200 only after the email is accepted.
2. **Overdue reminders.** Every day at 09:00 UTC n8n asks for overdue loans, emails
   each borrower and saves "sent" or "failed" for each one.
3. **Report failures.** Runs when either workflow fails, and shows the failure on
   LendLoop's admin page.

### Reliability

- **No lost messages.** A loan change and its message are saved together. Convex tries
  delivery up to 5 times, with growing pauses. A job every 10 minutes picks up
  deliveries that were cut off.
- **No duplicate records.** Every message has a fixed key. A reminder's key is the loan
  plus the day, so saving the same status twice changes nothing, and "sent" is final.
- **Few duplicate emails.** n8n remembers the last 1,000 events it sent and skips
  repeats. A duplicate is still possible if n8n stops between sending an email and
  recording it. I chose that over the opposite risk, a message that never arrives.
- **No silent failures.** Failed messages and failed runs appear on the admin page, and
  each loan shows its recent messages. If LendLoop itself is unreachable, the failed run
  is still listed in n8n.

## Security and data decisions

- **Permissions live in Convex.** Every function checks the signed-in user. The pages
  hide what you can't use, but nothing depends on that.
- **Roles can't be set from the app.** The first admin is made from the command line, and
  signing in again never changes a role.
- **Same answer for "missing" and "not yours"**, so ids can't be probed.
- **Signed both ways.** Each direction has its own secret and uses HMAC-SHA256 over the
  time and the exact body. Requests older than 5 minutes are refused. Calls to LendLoop
  also sign the path, so a request can't be replayed on another endpoint.
- **Secrets** are in environment variables and encrypted n8n credentials. The workflow
  files hold only credential names.
- **Visitors get names and categories**, with nothing that points to an owner.
- **Email addresses are never sent to the browser**, not even to admins. n8n receives the
  recipient's address, the tool's name and the dates, and no names of other people.
- **n8n keeps little.** Successful runs are not stored. Failed runs are deleted after 7
  days, and failure reports leave out error messages because they can contain an email.
- **Local only.** Docker opens the n8n and mailbox ports to your computer alone.

## Before production

- Run n8n with Postgres behind HTTPS, with its own backup of the encryption key, and
  move the memory of sent events from n8n into a database.
- Send email through a real provider, and handle bounces and unsubscribes.
- Limit how often a user can call each function. Today there are only caps on open
  requests (10) and listings (50).
- Add a Clerk webhook, so deleting an account also deletes its data here.
- Record admin actions in an audit log.
- Add alerts for failed messages, instead of relying on an admin to look.
- Page through long lists. Browsing shows up to 200 tools, and one daily run handles up
  to 200 reminders.
- Add a full Content Security Policy that covers Clerk and Convex.
- Use local time zones. "Today" is UTC everywhere for now.
