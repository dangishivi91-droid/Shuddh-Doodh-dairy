# Dairy backend configuration

The backend requires `DJANGO_SECRET_KEY` and reads its settings from environment variables. Generate a local development key with:

```powershell
python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
```

Set that value as `DJANGO_SECRET_KEY` before starting Django. For local development, set `DJANGO_DEBUG=true` and use the localhost host/origin values shown in `.env.example`. The example file is documentation only; Django does not load it automatically.

In production, keep `DJANGO_DEBUG=false`, set a unique secret key, set `DJANGO_ALLOWED_HOSTS` and `DJANGO_CORS_ALLOWED_ORIGINS` to the actual deployment hosts, and serve the backend over HTTPS. SSL redirects, secure session/CSRF cookies, and a one-year HSTS policy are enabled when debug mode is off. If copying `.env.example`, change `DJANGO_SECURE_HSTS_SECONDS=0` to `31536000`. Only enable HSTS for subdomains or preload after confirming every affected host supports HTTPS.

The console email backend is used in development. Production defaults to SMTP; set `DJANGO_EMAIL_HOST`, credentials, port, and TLS options before sending email. `.env.example` lists the available mail and HSTS variables.

The local workspace runs without a Clerk sign-in gate. Clerk environment variables are not required for local frontend or API access.

The frontend reads `VITE_API_BASE_URL` from its environment. Copy `frontend/.env.example` to `.env` when overriding the Django API address, then restart Vite.

For local development in PowerShell, configure backend values from `.env.example` in the same terminal, run `python manage.py migrate` and `python manage.py runserver` from `backend`, then run `npm run dev` from `frontend`. The migration adds the API token table and does not delete existing dairy data.

The API uses the configured Django database. Existing database records are not deleted or seeded as part of this connection.

The local API is open to the running frontend. Add authentication and restrict `DEFAULT_PERMISSION_CLASSES` before exposing this installation outside a trusted local network.
