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

## Login and roles

People sign in with their **mobile number and password**. The API uses DRF token authentication and every endpoint except `/api/` and the sign-in/sign-up endpoints requires a logged-in user, in development too.

Roles (stored on `UserProfile.role`) and what they can do:

| Role | Access |
|---|---|
| owner, manager | Everything |
| accountant | Read all operations data, add/edit finance transactions |
| collection | Record milk collections, add vendors |
| delivery | Record deliveries, add walk-in customers |
| customer | Only `/api/me/` (own deliveries, bills and payments) |

Customers create their own account from the Sign up page. Create the first owner account with:

```powershell
python manage.py create_account --role owner --name "Owner Name" --phone 98XXXXXXXX
```

The owner or a manager can then add staff logins through `POST /api/auth/staff/`. Running `seed_data.py` also creates demo logins for local development; the numbers and password are listed at the bottom of that file.

Login and sign-up are rate limited to 10 attempts per minute per IP (`DJANGO_AUTH_THROTTLE_RATE`).
