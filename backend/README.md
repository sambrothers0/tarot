# Tarot accounts API

Optional FastAPI service behind Tarot's "Sign in with Google". It knows who you
are and the scans you chose to save: **no save file or path is ever sent here**,
and a scan result only when you press "Keep this reading". The frontend works fully without it.

Stack: FastAPI · SQLAlchemy 2 (sync, psycopg 3) · Alembic · Neon Postgres ·
hosted on Google Cloud Run (free tier, scales to zero).

## API

| Method | Path | Auth | |
|---|---|---|---|
| GET | `/health` | — | Health check / wake-up ping. Never touches the DB. |
| POST | `/auth/google` | — | `{credential}` (Google ID token) → `{token, expires_at, user}`. First sign-in creates the account. |
| POST | `/auth/logout` | bearer | Revoke this session. 204. |
| GET | `/me` | bearer | The signed-in user. |
| DELETE | `/me` | bearer | Delete the account; sessions and saved scans cascade. 204. |
| GET | `/scans` | bearer | Saved scans, newest scan first: metadata + a 48-point preview, never the coordinates. |
| POST | `/scans` | bearer | Save a scan. `coords` is base64 of the browser-packed blob (`frontend/src/lib/coordsCodec.ts`). 201. |
| GET | `/scans/{id}/coords` | bearer | The packed blob, `application/octet-stream`, cached `immutable` by the browser. |
| PATCH | `/scans/{id}` | bearer | `{name}` — rename; blank clears it. |
| PUT | `/scans/{id}/pins` | bearer | `{pins: [{x, z, title, note, color, faded}]}` — replace the notes on the map's pins, 100 at most. |
| DELETE | `/scans/{id}` | bearer | 204. |

Interactive docs at `/docs` when running.

**Sessions.** The backend verifies Google's ID token once (signature, audience =
`GOOGLE_CLIENT_ID`, `email_verified`), then issues its own random bearer token
(30 days). Only its SHA-256 is stored, so a database leak leaks no live
sessions. Bearer tokens rather than cookies because the frontend (`github.io`)
and the API (`run.app`) are different sites, where a cookie would be
third-party and blocked. Expired sessions are swept on each sign-in.

## Local development

```bash
cp .env.example .env      # fill in DATABASE_URL and GOOGLE_CLIENT_ID
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload     # http://localhost:8000
uv run pytest                            # SQLite in-memory, Google stubbed
```

Frontend side: create `frontend/.env.local` with

```
VITE_API_URL=http://localhost:8000
VITE_GOOGLE_CLIENT_ID=<same client ID>
```

A new migration: `uv run alembic revision --autogenerate -m "…"`, then review it.

## One-time setup

### Google
1. Google Cloud Console → APIs & Services → Credentials → **Create OAuth client
   ID** → *Web application*. (Configure the consent screen first if asked:
   External, scopes `email`, `profile`, `openid`.)
2. **Authorized JavaScript origins**: `https://<you>.github.io` and
   `http://localhost:5173`. No redirect URIs needed.
3. Copy the client ID. It is public; there is no client secret in this flow.

### Neon
1. Create a project and database.
2. Copy the **direct** connection string (not the `-pooler` host), keeping
   `sslmode=require`. The `postgresql://` prefix is rewritten to psycopg 3
   automatically.

### Google Cloud Run
Use the same Google Cloud project as the OAuth client. It needs a billing
account attached; usage inside the free tier is not charged.

1. One-time:
   ```bash
   gcloud config set project <project-id>
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
       artifactregistry.googleapis.com secretmanager.googleapis.com
   # Store the Neon URL as a secret, straight from .env so it is never echoed.
   grep '^DATABASE_URL=' .env | cut -d= -f2- | tr -d '\n' \
       | gcloud secrets create tarot-database-url --data-file=-
   ```
   Then grant the runtime service account (`<project-number>-compute@developer.gserviceaccount.com`)
   `roles/secretmanager.secretAccessor` on that secret.
2. Deploy (and redeploy) with `GOOGLE_CLIENT_ID=… ./deploy.sh`. It builds the
   `Dockerfile` with Cloud Build and deploys to `us-central1` with
   `--min-instances 0 --max-instances 1`, which keeps it inside the free tier
   and matches the small connection pool.
3. Migrations run on every boot (`alembic upgrade head`), so a deploy is the
   whole release. A failed migration fails the revision and the old one keeps
   serving.

### GitHub Pages
Set repository variables `VITE_API_URL` (the `run.app` service URL) and
`VITE_GOOGLE_CLIENT_ID`; the deploy workflow passes them to the build.

## Free-tier behaviour

Cloud Run scales to zero when idle and Neon suspends the database, so
the first request after a quiet spell is slow. The frontend pings `/health` on
page load so the server is usually warm by the time anyone signs in;
`pool_pre_ping` recovers the connections Neon drops while suspended.

## Cost guards

Google Cloud has no built-in spending cap, so this project builds one. Everything
here stays inside the free tier under normal use; these limits bound abuse.

| Guard | Where | What it bounds |
|---|---|---|
| One small instance, scale to zero, request-time billing, 30 s timeout | `deploy.sh` | Worst case is one 256 MiB instance busy all month |
| At most 10 sessions per user | `MAX_SESSIONS_PER_USER`, `routes/auth.py` | Rows one Google account can create by replaying sign-ins |
| Saved scans: 100 per user, 2 MB each, 20 MB per user, 300 MB in total | `MAX_SCAN*` in `config.py`, `routes/scans.py` | Neon's 0.5 GB storage, however many accounts sign up. Over a limit, keeping a reading answers 507 with a reason |
| Coordinates packed in the browser; blobs cached `immutable` | `lib/coordsCodec.ts`, `routes/scans.py` | Egress (1 GB/month free): a 100k-match scan is tens of KB, and reopening a map is a cache hit |
| Request bodies capped at 3 MB (413), chunked bodies without a length refused (411) | `MAX_BODY_BYTES`, `limits.py` | Memory on the 256 MiB instance: nothing oversized is ever read or parsed |
| 120 requests a minute per user; 20 sign-ins a minute in total (429 + `Retry-After`) | `REQUESTS_PER_MINUTE_PER_USER`, `SIGN_INS_PER_MINUTE`, `limits.py` | One account (or a sign-in flood) hogging the single instance and Neon's compute hours |
| 30 MB of responses a day, then 503 until tomorrow (`/health` exempt) | `EGRESS_BYTES_PER_DAY`, `limits.py` | Egress: a script re-downloading blobs past the browser cache would otherwise burn the 1 GB month in minutes |
| Keep only the 2 newest images | `infra/artifact-cleanup.json` | Artifact Registry storage (0.5 GB free) |
| $1 budget → Pub/Sub → kill switch | `infra/billing-killswitch/` | Total spend: unlinks billing from the project once spend reaches $1 |

Neon's free plan has no card on file: over its limits it pauses, it never bills.

The limits in `limits.py` live in memory. That is only sound because there is
exactly one instance, and a restart or scale-to-zero resets them: they blunt
an attack while it runs, and the kill switch stays the hard cap. Nothing keys
on client IP, because Cloud Run passes through whatever `X-Forwarded-For` the
client sent; per-user keys come from a verified session instead. An
unauthenticated flood is the one thing the app cannot stop on its own (that
needs Cloud Armor, which is not free); the kill switch bounds what it costs.

`/docs` and `/openapi.json` are off unless `EXPOSE_DOCS=true` (set it in your
local `.env`). `backend/.gcloudignore` keeps `.env` out of the source upload
that `gcloud run deploy --source .` makes to Cloud Build.

### Kill switch setup (done once)

```bash
gcloud pubsub topics create billing-killswitch
gcloud iam service-accounts create billing-killswitch
SA=billing-killswitch@<project>.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding <project> --member=serviceAccount:$SA \
  --role=roles/billing.projectManager --condition=None     # to unlink billing
(cd ../infra/billing-killswitch && gcloud functions deploy billing-killswitch --gen2 \
  --region us-central1 --runtime python312 --source . --entry-point stop_billing \
  --trigger-topic billing-killswitch --service-account $SA \
  --set-env-vars TARGET_PROJECT_ID=<project> --memory 256Mi --max-instances 1 \
  --no-allow-unauthenticated)
gcloud run services add-iam-policy-binding billing-killswitch --region us-central1 \
  --member=serviceAccount:$SA --role=roles/run.invoker     # so the trigger can call it
gcloud billing budgets create --billing-account=<account> --display-name="tarot hard cap" \
  --budget-amount=1.00USD --filter-projects=projects/<project> \
  --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0 \
  --notifications-rule-pubsub-topic=projects/<project>/topics/billing-killswitch
gcloud artifacts repositories set-cleanup-policies cloud-run-source-deploy \
  --location us-central1 --policy ../infra/artifact-cleanup.json --no-dry-run
```

Test it without tripping it (cost below budget only logs the notification), then
confirm the unlink permission with the IAM troubleshooter:

```bash
gcloud pubsub topics publish billing-killswitch --message='{"costAmount":0.01,"budgetAmount":1.0}'
gcloud functions logs read billing-killswitch --region us-central1 --limit 5
gcloud policy-intelligence troubleshoot-policy iam //cloudresourcemanager.googleapis.com/projects/<project> \
  --principal-email=$SA --permission=resourcemanager.projects.deleteBillingAssignment
```

If it ever fires, the API goes down and the static site keeps working. Re-link
billing in the console (Billing → My projects) once the cause is dealt with.
Budget data lags by hours, so actual spend can overshoot $1 slightly.
