# Semantic search deployment (AWS EC2 + RDS)

The Node API is the only public service. The Python search service stays on
loopback, so nothing new is exposed on the network and the security group does
not change.

```
browser -> nginx/client -> Node API :3000
                              |  POST /search, /index/*  (loopback, bearer token)
                              v
                        Python FastAPI :8001  ->  FAISS index on EBS
                              |
                              +-> Gemini embeddings (outbound HTTPS)
SQL Server (RDS) is the source of truth for books and stock.
```

Vector search only ranks book IDs. Every result set is re-read from SQL Server
(`bookService.getSemanticClientBooks`), so price, stock and soft deletes are
never served from the index.

## Keeping vectors in sync

Three layers, cheapest first:

1. **Live updates.** With `AI_INDEX_SYNC_ENABLED=true`, `bookService` marks a
   book dirty after create/update/archive commits. `aiIndexSync` coalesces the
   ids, re-reads the rows, and pushes only books whose document hash changed
   (`POST /index/books`, `DELETE /index/books/{id}`). Failures are retried and
   never fail the admin request.
2. **Reconcile.** `npm run ai:reconcile` exports the eligible catalog and calls
   `POST /index/sync` with `prune=true`. It adds, refreshes and drops exactly the
   differences, so it repairs anything the live path missed (service restart,
   Gemini outage, direct SQL edits). Run it from a timer. A full catalog sync
   embeds every changed book, so it gets its own budget
   (`AI_INDEX_SYNC_TIMEOUT_MS`, default 5 minutes) instead of the 20s search
   timeout. If that timer fires, the Python service keeps working and finishes
   the batch: the command reports a timeout while the index still lands
   correct, and a rerun then costs nothing because unchanged documents are
   skipped by hash.
3. **Full rebuild.** `npm run ai:export` + `python -m ai_service.build` +
   `python -m ai_service.activation` for a model change or a corrupted
   directory. See [ai-index-activation.md](ai-index-activation.md).

## One-time server setup

Adjust `/srv/bookstore` and `ubuntu` to the actual checkout path and user.

`exportAiBooks.js` reads the catalog inside a snapshot-isolation transaction, so
the database must allow it once (this does not change the behaviour of other
connections):

```sql
ALTER DATABASE [BookStore] SET ALLOW_SNAPSHOT_ISOLATION ON;
```

Without it the export fails with an opaque `AggregateError`.

```bash
python3 -m venv /srv/bookstore/.venv-ai
/srv/bookstore/.venv-ai/bin/pip install -r /srv/bookstore/requirements.txt
```

Two environment files, neither committed (`.env*` is gitignored):

`/srv/bookstore/.env.ai` — read by the Python service (`ai_service/config.py`
loads it from the checkout root, and `deploy/ai-service.service` passes it to
systemd through `EnvironmentFile`):

```text
GEMINI_API_KEY=...
AI_INTERNAL_TOKEN=<long random string>
AI_DATA_DIR=/srv/bookstore/ai-data
```

`/srv/bookstore/server/.env` — add for the Node API:

```text
PYTHON_AI_SERVICE_URL=http://127.0.0.1:8001
AI_INTERNAL_TOKEN=<same value as above>
AI_INDEX_SYNC_ENABLED=true
TRUST_PROXY=1
```

`AI_INDEX_SYNC_ENABLED` stays `false` by default so local development and the
test suite never call Gemini.

### Rate limiting behind Nginx

`POST /api/books/semantic-search` and `POST /api/auth/refresh` are rate limited
per client IP (`req.ip`). When the Node API sits behind Nginx every socket peer
is `127.0.0.1`, so without a trusted proxy those limiters bucket all customers
together: one minute of combined traffic (or a single spammer) trips a `429` for
everyone. `TRUST_PROXY` fixes this:

- `TRUST_PROXY` is the number of reverse-proxy hops Express may trust from
  `X-Forwarded-For`. It defaults to `1` when `NODE_ENV=production` and `false`
  otherwise. Set it to your real hop count (`1` for a single Nginx in front).
- Never set it higher than the number of proxies you actually run: a larger hop
  count lets a client forge `X-Forwarded-For` and pick its own bucket.
- Nginx must overwrite, not append, the client address, so a spoofed header from
  the browser cannot survive. In the `location` that proxies to `:3000`:

  ```nginx
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $remote_addr;
  ```

  With `$remote_addr` (not `$proxy_add_x_forwarded_for`) Nginx rebuilds the
  chain from the real socket, which is what one trusted hop expects.


Environment variables beat the file: `GEMINI_API_KEY`, `GOOGLE_API_KEY` and
`GOOGLE_GEMINI_BASE_URL` already exported in the shell win over `.env.ai`, so a
leftover proxy setting makes every embedding fail with HTTP 404
(`unsupported Gemini endpoint`). Unset them, or start the service from a clean
shell. On a developer machine `npm run ai:serve` (from `server/`) does this for
one child process: it removes those three names from the uvicorn environment,
keeps everything else, and prints which source each setting came from. The
virtualenv must exist at `.venv-ai` next to the repository root.

## Staging deployment (PM2 + GitHub Actions)

EC2 staging runs from `/home/ubuntu/Website-SERN-stack` (branch `dev`, user
`ubuntu`, `t3.small` with 2 GB RAM) and manages both `bookstore-backend` and
`bookstore-ai` with PM2 via `.github/workflows/deploy.yml`:

- Verifies `.env.ai` exists on EC2 and is not tracked locally or on `origin/dev`
  (same guard as `server/.env`).
- Creates `.venv-ai` if absent and installs `requirements.txt` only when its
  SHA-256 differs from `.venv-ai/.requirements.sha256`.
- Builds the initial FAISS index into `ai-data/` if `ai-data/manifest.json`
  does not exist yet.
- Unsets `GEMINI_API_KEY`, `GOOGLE_API_KEY`, and `GOOGLE_GEMINI_BASE_URL` and
  exports `AI_DATA_DIR=/home/ubuntu/Website-SERN-stack/ai-data` before starting
  or restarting `bookstore-ai` (`127.0.0.1:8001`, `--workers 1`).
- Polls `http://127.0.0.1:8001/health` until `status` is `"ok"` and
  `indexLoaded` is `true`, runs `npm run ai:reconcile`, and runs `pm2 save`.

One-time EC2 steps for `ubuntu`:

1. Enable 2 GB swap on `t3.small` if not already present (prevents OOM during
   pip installs or index rebuilds).
2. Configure PM2 to restart both processes after reboot (run the command that
   `pm2 startup` prints):

   ```bash
   pm2 startup
   pm2 save
   ```

3. Schedule reconcile every 30 minutes via `crontab -e`:

   ```cron
   */30 * * * * cd /home/ubuntu/Website-SERN-stack/server && /usr/bin/npm run ai:reconcile >> /home/ubuntu/ai-reconcile.log 2>&1
   ```

## Install the services (systemd alternative)

> Staging EC2 (`Website-SERN-stack`) does **not** use these units: it runs
> `bookstore-ai` under PM2 via GitHub Actions (see the section above). The
> systemd units below (`/srv/bookstore`) are only an alternative for a VM
> without CI/CD. Never enable both — they fight over port 8001.

```bash
sudo cp deploy/ai-service.service /etc/systemd/system/ai-service.service
sudo cp deploy/ai-index-reconcile.service /etc/systemd/system/
sudo cp deploy/ai-index-reconcile.timer /etc/systemd/system/
sudo systemctl daemon-reload
```

## First index on the server

The index is built from the live catalog, so it must be built on (or pointed at)
the database that serves the app.

```bash
cd /srv/bookstore
node server/src/scripts/exportAiBooks.js /tmp/books-snapshot.json
.venv-ai/bin/python -m ai_service.build /tmp/books-snapshot.json /tmp/ai-candidate
.venv-ai/bin/python -m ai_service.activation /tmp/ai-candidate
mkdir -p /srv/bookstore/ai-data
cp /tmp/ai-candidate/* /srv/bookstore/ai-data/
```

Then start and verify:

```bash
sudo systemctl enable --now ai-service ai-index-reconcile.timer
curl -s http://127.0.0.1:8001/health
curl -s -X POST http://127.0.0.1:8001/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"sách về sinh tồn trên hành tinh khác","topK":5}'
```

`/health` must report `status: "ok"` and an `indexedBooks` count close to
`SELECT COUNT(*) FROM dbo.books WHERE isDelete = 0`.

## Verifying live sync

1. Create a book in the admin UI with a title that keyword search would miss.
2. Wait for `AI_INDEX_SYNC_DELAY_MS` (5s default), then search for it with
   `POST /api/books/semantic-search` — it must appear.
3. Archive the book and repeat: it must disappear.
4. `journalctl -u ai-service -n 50` shows every embedding failure.

## Cost and failure notes

- One embedding call per *changed* document, plus one per search query. A full
  catalog of ~120 books is ~120 calls; reconcile of an unchanged catalog is 0.
- If Gemini is down, `/search` returns 502 and the client falls back to the
  normal keyword list; book mutations still succeed.
- Roll back an index by pointing `AI_DATA_DIR` at the previous directory and
  restarting `ai-service`; the candidate directories are immutable.
