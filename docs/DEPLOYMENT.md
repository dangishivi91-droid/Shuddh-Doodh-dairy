# Deployment

Nothing has been deployed yet. This is the checklist for doing it.

## Environment variables
| Variable | Production value |
|---|---|
| `DJANGO_DEBUG` | `false` (the default is `true`, so this must be set) |
| `DJANGO_SECRET_KEY` | long random secret |
| `DJANGO_ALLOWED_HOSTS` | your API host |
| `DJANGO_CORS_ALLOWED_ORIGINS` | your web app address |
| `DJANGO_TIME_ZONE` | `Asia/Kolkata` |
| `DJANGO_MEDIA_ROOT` | folder for private uploads, outside the web root, backed up |
| `DJANGO_DB_NAME` | set to use PostgreSQL |
| `DJANGO_DB_USER`, `DJANGO_DB_PASSWORD`, `DJANGO_DB_HOST`, `DJANGO_DB_PORT` | PostgreSQL login |

The frontend's API address is set at build time; see `frontend/src/apiConfig.js`.

## Steps
1. `pip install -r requirements.txt` (add `-r requirements-postgres.txt` for PostgreSQL).
2. `python manage.py migrate`
3. `python manage.py check --deploy`
4. Run the API behind a WSGI server (for example gunicorn on Linux) and HTTPS.
5. `npm ci && npm run build` in `frontend/`, then serve `frontend/dist/`.
6. Do **not** run `seed_data.py` on production; it creates demo logins.

The PostgreSQL option has not been tried against a real PostgreSQL server yet.
Run the tests once with it before relying on it: `python manage.py test dairy`.

## Scheduler (once a day, early morning)
    python manage.py run_daily_jobs --bill --remind
Creates the day's delivery sheet, bills the previous month on the 1st, and records
payment reminders. Running it twice does not duplicate anything. Use cron on Linux
or Task Scheduler on Windows, and watch for a non-zero exit code.

## Backup and restore
    python manage.py backup_data /path/to/backups
writes one zip with all data and uploaded files. It contains personal data and
password hashes, so store it somewhere private and copy it off the server.

To restore into an empty database: unzip, run `python manage.py migrate`, then
`python manage.py loaddata data.json`, and copy the `media/` folder to
`DJANGO_MEDIA_ROOT`. Practise this once before you need it.

## Old finance entries
    python manage.py import_legacy_finance <dairy-slug>          # preview
    python manage.py import_legacy_finance <dairy-slug> --apply  # save
Take a backup first, and do not apply it if opening balances already include those
receipts and payments.
