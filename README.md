# CleanCity

See it. Report it. Clean it.

CleanCity turns a photo or a spoken complaint into a located, prioritised task for the
sanitation team, and answers the resident out loud with ElevenLabs.

## How it works

1. **Report:** a resident adds a photo, types or says the problem in English, and confirms the location.
2. **Classify:** the app suggests the problem type, priority and department, and checks for repeat reports within 75 metres.
3. **Assign:** an admin assigns a worker, and can correct any suggestion.
4. **Resolve:** the worker cleans the site and uploads a photo.
5. **Confirm:** the resident confirms, or sends the team back.

Every step has a voice message. Residents also get a collection schedule with a spoken reminder.

## Run it on Windows

Install Python 3.10+ and Node.js 20.9+, then double-click `start.bat`. It opens http://localhost:3000.

## Run it by hand

Backend, in one terminal:

```
cd backend
python -m venv .venv
.venv\Scripts\activate          (Mac/Linux: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env          (Mac/Linux: cp)
python seed.py --demo
python app.py
```

Frontend, in a second terminal:

```
cd frontend
npm install
npm run dev
```

## Demo accounts

Password for all of them: `cleancity-demo`

| Role | Email |
| --- | --- |
| Resident | resident@demo.test |
| Admin | admin@demo.test |
| Worker | kumar@demo.test |
| Worker | selvi@demo.test |

These are for local demos only. On a public site, skip `--demo` and create an admin with
`python seed.py --admin you@example.com`.

## Expected times

Each report shows when the site should be clean, based on its priority. These are targets, not
guarantees. Change them in `TARGET_HOURS` in `backend/triage.py`.

| Priority | Worker assigned within | Site clean within |
| --- | --- | --- |
| High | 4 hours | 24 hours |
| Medium | 8 hours | 48 hours |
| Low | 12 hours | 72 hours |

## Keys

Put these in `backend/.env`, then restart the backend. Never commit that file.

| Key | What it does | Without it |
| --- | --- | --- |
| `ELEVENLABS_API_KEY` | Voice replies and voice complaints | Replies use the device's own voice, and complaints are typed |
| `ANTHROPIC_API_KEY` | Recognises the problem in a photo | The type is guessed from words in the description, or picked by the resident |

The ElevenLabs key needs access to Text to Speech, Speech to Text and Voices (read).
Voice files are saved and reused, so the same sentence uses credits once.

## PostgreSQL

The app uses a local SQLite file by default. For PostgreSQL, create a database and set `DATABASE_URL`
in `backend/.env`.

## Put it on GitHub

Run this while signed in to GitHub as the repository owner, from this folder. Create an empty repository
named `CleanCity` on GitHub first.

```
git init -b main
git config user.name "YOUR NAME"
git config user.email "YOUR GITHUB EMAIL"
git add .
git commit -m "Add CleanCity app"
git remote add origin https://github.com/YOUR_USERNAME/CleanCity.git
git push -u origin main
```

## Put it online

The website runs on Netlify, the Flask backend on Render, and the data in a hosted PostgreSQL
database such as Neon or Supabase. Push the code to GitHub first.

1. **Database:** create a PostgreSQL project and copy its connection link (`postgresql://...`).
2. **Backend:** in Render choose New, then Blueprint, and pick this repository. Render reads
   `render.yaml` and asks for:
   - `DATABASE_URL`: the link from step 1
   - `ELEVENLABS_API_KEY`: your key
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD`: the admin login for the live site
   - `DEMO_PASSWORD`: a new password to add the demo accounts, or leave it empty for none
3. Open `https://YOUR-BACKEND.onrender.com/api/health`. It should show `{"ok":true}`.
4. **Website:** in Netlify add a new site from the same repository. Before the first deploy, add the
   environment variable `BACKEND_URL` with the Render address. Netlify reads `netlify.toml`.

If `BACKEND_URL` changes later, deploy the Netlify site again.

Free Render services sleep after 15 minutes without visitors and take about a minute to wake, so
open the site shortly before a demo.

## Good to know

- Phones only allow the microphone and location on HTTPS sites. On the same computer, `localhost` works.
- The collection reminder works while the Collection page is open.
- Photos are sent to the Claude API, and recordings to ElevenLabs, only when those keys are set.

## Tests

```
cd backend
python -m pytest
```
