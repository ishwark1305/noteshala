# NoteShala Deployment

This guide deploys the FastAPI backend to Render and the Expo web app to
Vercel. The backend runs on Python 3.11; the mobile frontend is exported as a
static single-page web app.

## 1. Create a Supabase project

1. Create a project in the Supabase dashboard and save the database password.
2. From **Project Settings → API**, copy the project URL, service-role key, and
   JWT secret. Use the service-role key only in the backend environment.
3. In **SQL Editor**, run `backend/sql/schema.sql` first, then
   `backend/sql/schema_tools.sql`. The schema creates the application tables,
   policies, retrieval functions, and study-tool assets.
4. From **Storage**, create a **private** bucket named `noteshala-assets`.
   Set its upload-size limit high enough for the configured backend
   `MAX_UPLOAD_MB` and generated audio files.

## 2. Configure and deploy the backend

1. Create a Render Blueprint from the repository root using `render.yaml`.
   It builds `backend/Dockerfile`, starts Uvicorn on Render's `$PORT`, and
   checks `/health`.
2. In Render's service environment, provide values for the keys listed in
   `render.yaml` (the Blueprint intentionally contains no secrets or values):
   - Supabase: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
     `SUPABASE_JWT_SECRET`, `SUPABASE_STORAGE_BUCKET`
   - CORS: `ALLOWED_ORIGINS`
   - Upload/ingest: `MAX_UPLOAD_MB`, `MAX_PDF_PAGES`
   - Gemini: `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EMBED_MODEL`,
     `GEMINI_IMAGE_MODEL`, `GEMINI_TIMEOUT_SECONDS`, `EMBED_DIM`
   - Retrieval/tools: `RELEVANCE_MIN`, `MIN_TOOL_CHARS`, `ENABLE_AI_IMAGE`
   - Audio: `SARVAM_API_KEY`, `SARVAM_TTS_MODEL`, `SARVAM_VOICE_A`,
     `SARVAM_VOICE_B`, `SARVAM_TIMEOUT_SECONDS`, `SARVAM_TEXT_LIMIT`,
     `MAX_AUDIO_CHARS`
3. Set `SUPABASE_STORAGE_BUCKET` to `noteshala-assets`. Set `ALLOWED_ORIGINS`
   to the exact production web origin (scheme and hostname, no path), for
   example `https://your-app.vercel.app`. You can reserve the Vercel project
   name first; if the final domain is not known yet, update this variable and
   redeploy the backend after the web deployment.
4. Set Gemini model names and numeric limits to values appropriate for your
   account and deployment. Keep `ENABLE_AI_IMAGE=false` unless image generation
   and private storage are configured.
5. Deploy the Render service and check `https://<render-host>/health` returns
   `{"status":"ok"}`.

Render's free web-service tier may spin down while idle. Expect a cold start and
slower first request after inactivity; use a paid always-on instance if that is
not acceptable.

## 3. Configure Supabase Auth URLs

1. In **Authentication → URL Configuration**, set **Site URL** to the final
   production web URL, for example `https://your-app.vercel.app`.
2. Add that exact URL to **Redirect URLs**. Add the URL wildcard
   `https://your-app.vercel.app/**` if you will use redirects to nested app
   routes or preview deployments.
3. Configure production email delivery/SMTP and email-confirmation behavior
   under **Authentication** before inviting real users. Test the confirmation
   link from the deployed site.

The app's current sign-up flow does not pass a custom `emailRedirectTo`, so
Supabase's configured Site URL is the confirmation redirect target.

## 4. Deploy the web frontend to Vercel

1. Import the repository into Vercel and set **Root Directory** to `mobile`.
2. Add these environment variables for Production (and Preview if used):
   - `EXPO_PUBLIC_API_URL`: deployed backend origin, e.g.
     `https://<render-host>`
   - `EXPO_PUBLIC_SUPABASE_URL`: Supabase project URL
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`: Supabase anon/publishable key (never the
     service-role key)
3. Leave the build command as configured in `mobile/vercel.json`:
   `npx expo export --platform web`. The output directory is `dist`; the
   rewrite to `/index.html` lets Expo Router client-side routes load on refresh.
4. Deploy. If Vercel assigns a different production hostname than expected,
   update backend `ALLOWED_ORIGINS` and Supabase Auth's Site URL/Redirect URLs,
   then redeploy the backend and web app as needed.

These are the only `EXPO_PUBLIC_*` variables referenced by the frontend.
Values are embedded in the public web bundle; never put secrets in them.

## 5. Smoke-test the API

Sign in to a test account in the deployed web app. In the browser's developer
tools, open **Application → Local Storage** for the production origin and find
the Supabase auth entry (`sb-<project-ref>-auth-token`). Copy its `access_token`
value only; treat it as a password and provide it through the environment
rather than committing it or saving it in the repository. The script checks
`/health` and authenticated `/me`,
`/subjects`, `/sources`, and `/progress/weak-topics` endpoints without printing
the token or response bodies.

PowerShell:

```powershell
$env:NOTESHALA_API_URL = "https://<render-host>"
$env:NOTESHALA_TEST_TOKEN = "<temporary-supabase-access-token>"
python scripts\smoke_test.py
Remove-Item Env:NOTESHALA_TEST_TOKEN
```

You can also pass `--base-url` and `--token`, but environment variables avoid
placing the bearer token in shell history.

## 6. End-to-end web smoke test

1. Open the production Vercel URL and create a test account. Complete the
   Supabase email-confirmation flow if enabled.
2. Create a subject and upload a small PDF or text note. Wait until processing
   completes.
3. Ask a question supported by that note in Chat; confirm an answer and
   citation are shown.
4. Generate a quiz from the same subject and confirm questions load and can be
   answered.
5. Refresh a nested route (for example `/tools` or `/subjects`) to verify the
   Vercel SPA rewrite works.

## Dashboard actions you must complete manually

- Create the Supabase project, run both SQL files, and create the private
  `noteshala-assets` Storage bucket.
- Copy Supabase, Gemini, and Sarvam credentials into Render's environment.
- Set Render `ALLOWED_ORIGINS` to the final Vercel origin.
- Set Vercel's three `EXPO_PUBLIC_*` values and choose the `mobile` root
  directory.
- Set Supabase Auth's Site URL and Redirect URLs; configure production SMTP
  and confirmation behavior.
- Run the API smoke test and the signup/upload/chat/quiz browser smoke test.
