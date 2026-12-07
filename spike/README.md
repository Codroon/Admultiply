# Pipeline spike, complete

De-risking the one genuinely unknown part of AdMultiply: **can we turn one
60 to 120s ad into three vertical micro-ads a marketer would actually run?**

**Answer: yes.** Validated on a real client ad. Auth, billing and queues are
known problems; this wasn't, so it was built and tested first, standalone, no
FastAPI, no Celery, no database.

```
video.mp4
   ↓  ffprobe        duration, resolution, codec, audio
   ↓  bar detection  strip baked-in letterbox/pillarbox
   ↓  TwelveLabs     what is SEEN: framing, on-screen text, moments
   ↓  Whisper-1      what is SAID: transcript + word timings
   ↓  beat splitting our code: cut the script into clauses
   ↓  GPT-4o Mini    UNDERSTAND: the brief, product, arc, moments, angles
   ↓  GPT-4o Mini    STORYLINES: one cut per angle, composed from moments
   ↓  FFmpeg         cut, bridge, reframe 9:16, fade, encode
3 clips + report.json
```

The AI never touches the video file. It reads text and returns moment ids;
FFmpeg does all the video work. That's why it costs about a cent and takes
under a minute.

**Ads with no dialogue take a different path.** After transcription the
pipeline classifies the speech, `speech`, `sparse`, or `none`, by how much
of the runtime has words in it. A voiceover ad cuts on word boundaries. A
silent or music-only ad (a product montage, motion graphics, a before/after
with a soundtrack) has nothing to cut on, so it cuts on **scene changes**
instead: the moments come from what TwelveLabs *sees* rather than what
Whisper *hears*, the brief recommends visual angles (Before → After, How it
works, Feature spotlight), and any stretch the analysis left undescribed is
sliced into shots at its scene cuts so the planner can still reach it. This
is the case where visual analysis is load-bearing rather than a nice-to-have;
without it, a silent ad fails with a clear message instead of a hallucinated
transcript.

Planning is two passes on purpose. The first reads the transcript and the
visual analysis together and writes a brief a strategist would recognise:
what's being sold, the narrative arc, the ad broken into **moments** (each
rated as an opener, each noting what's on screen), and which three angles
this particular ad can support. The second composes one storyline per angle
from those moments, the way an editor thinks, rather than picking clauses
off a list. Distinctness is enforced in code: openings must be different
shots at least ~10s apart in the source, and cuts may share at most one
moment beyond that.

## Setup

```bash
winget install Gyan.FFmpeg     # ffmpeg 9.x
python --version               # 3.11+
```

The pipeline itself uses the standard library only, so the command line
scripts are clone-and-run. The API that the dashboard talks to needs a web
framework, listed in `requirements.txt`. Keys live in `.env.local` at the repo
root (gitignored):

```
OPENAI_API_KEY=...
TWELVELABS_API_KEY=...
```

## Running from the command line

```bash
python spike/run_pipeline.py <video>                  # full pipeline
python spike/run_pipeline.py <video> --watermark      # free-tier preview
python spike/run_pipeline.py <video> --captions on    # burn our captions
python spike/run_pipeline.py <video> --visual off     # skip TwelveLabs
python spike/run_pipeline.py <video> --replan         # new storylines, cached brief
python spike/run_pipeline.py <video> --rebrief        # new brief + storylines
```

Output and `report.json` land in `spike/output/`.

## Running with the dashboard

Two servers. The pipeline API needs the packages in `requirements.txt`:

```bash
pip install -r spike/requirements.txt

# terminal 1, the pipeline API, in laptop mode
cd spike && PIPELINE_DEV=1 uvicorn api:app --port 8000

# terminal 2, the dashboard
npm run dev
```

With `NEXT_PUBLIC_PIPELINE_URL=http://localhost:8000` in `.env.local`, the
dashboard at http://localhost:3000/dashboard uploads to the real pipeline:
the stepper reports live stages, the three slots are named as soon as
planning finishes, and clips appear one by one as each render lands. Remove
the variable and the dashboard falls back to the simulated demo.

`PIPELINE_DEV=1` is a laptop with no accounts and no bucket: one pretend
customer, jobs held in memory, files in `spike/store/`. `DEV_PLAN=plus` makes
the pretend customer a paying one. Without `PIPELINE_DEV` the API needs
Supabase and R2, exactly as it does on the server, and refuses to take jobs
until it has them.

| Endpoint | |
|---|---|
| `POST /jobs` | multipart `file`, optional `id`, `captions`. Spends one token |
| `GET /jobs` | the caller's own jobs, newest first |
| `GET /jobs/{id}` | stage, human-readable detail, planned slots, finished cuts |
| `POST /jobs/{id}/variations/{i}/refine` | re-cut one variation, paid plans only |
| `POST /jobs/{id}/variations/{i}/version/{n}` | switch a variation to an earlier version |
| `GET /refine-options` | the re-cut choices the dashboard offers |
| `GET /health` | 200 when this instance can take a job, 503 and the failing check when not |

Every job route needs `Authorization: Bearer <the customer's Supabase access
token>`. The dashboard sends it; the API asks Supabase who it belongs to.

## How it holds together

**The plan is decided here, never in the browser.** Each cut is rendered once
as a clean 1080x1920 master, and a 540x960 copy with the watermark is made
from it. Both are stored. When a customer asks for their videos, the API looks
up their plan and hands out links to one or the other: Free gets the low res,
watermarked copy and never holds a link to the master. Because both exist, a
customer who upgrades gets hi res versions of everything they already made,
with nothing rendered again.

**Tokens are spent and returned in the database.** `reserve_job` takes the
token and writes the job in one step, so two uploads at once cannot both spend
the last one. `fail_job` gives it back, once, if the job fails.

**The job is the row.** `public.jobs` in Supabase holds every job. A worker
takes the oldest waiting row with `claim_job`, says "still on it" every 20
seconds, and marks it ready. A job that goes quiet for 150 seconds belonged to
a server that stopped, and goes back in the line, three times at most. A
deploy hands its jobs back straight away. Nothing a customer needs lives only
on this server.

**The videos are in Cloudflare R2**, in a private bucket, under
`users/{user id}/{job id}/`. Nobody can open a file by guessing its address:
the API signs a link for the person asking, good for 24 hours.

The SQL for all of it is in `supabase/migrations/0002_launch.sql`.

## Deploying

The API runs on Railway from the `Dockerfile` in this folder. Everything that
differs between a laptop and a server is an environment variable.

| Variable | Required | Purpose |
|---|---|---|
| `SUPABASE_URL` | yes | the project the accounts and jobs live in |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | lets the API spend tokens and write jobs. Server only, never in the website's public variables |
| `SUPABASE_ANON_KEY` | no | used when checking a customer's login |
| `R2_ACCOUNT_ID` | yes | the Cloudflare account the bucket is in |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | yes | an R2 API token with read and write on the bucket |
| `R2_BUCKET` | no | default `admultiply-media` |
| `OPENAI_API_KEY` | yes | planning and transcription |
| `TWELVELABS_API_KEY` | yes | visual understanding |
| `ALLOWED_ORIGINS` | yes | comma separated origins the dashboard is served from. A `*` matches one label, so `https://admultiply-*-mujtaba-s-projects6.vercel.app` covers every Vercel preview build |
| `DATA_DIR` | set by the image | working files and the analysis cache; mount the volume here |
| `MAX_UPLOAD_MB` | no | largest source accepted, default 500 |
| `MAX_SOURCE_SECONDS` | no | longest source accepted, default 90 |
| `MAX_CONCURRENT_JOBS` | set by the image | jobs worked on at once, the rest wait in line |
| `MAX_ACTIVE_PER_USER` | no | jobs one customer may have in flight, default 2 |
| `MAX_JOBS_PER_HOUR` | no | uploads accepted per hour, everyone together, default 60 |
| `REFINE_CONCURRENCY` | set by the image | re-cuts worked on at once |
| `RENDER_WORKERS` | set by the image | cuts of one job rendered at once |
| `FFMPEG_THREADS` | set by the image | threads per render; unset means FFmpeg chooses |
| `RESEND_API_KEY` | no | a Resend key with sending access. With `ALERT_EMAIL`, problems are emailed; without, they are only logged |
| `ALERT_EMAIL` | no | comma separated addresses that get the alerts |
| `ALERT_FROM` | no | default `AdMultiply alerts <noreply@admultiply.io>`; must be on a domain verified in Resend |
| `ADMIN_URL` | no | the link in each alert, default `https://admultiply.io/admin` |
| `MONITOR_EVERY_S` | no | seconds between looks, default 300 |
| `ALERT_FAILURES_PER_HOUR` | no | failed uploads in an hour that count as a problem, default 3 |
| `ALERT_WAIT_MINUTES` | no | how long the front of the line may wait before it counts, default 15 |
| `ALERT_REPEAT_MINUTES` | no | how often a problem that lasts is emailed again, default 60 |

If a required one is missing the API starts, answers `/health` with 503 and
the name of what is missing, and takes no jobs. Railway's health check then
marks the deploy as failed rather than calling it a success. Do not count on
the previous deploy staying up, though: a service with a volume stops the old
one before the new one starts. So set the variables before pushing the code
that needs them.

**Watching.** Every five minutes `monitor.py` measures again what `/health`
reports (database, bucket, disk), counts failed uploads in the last hour, and
checks how long the front of the line has waited. A problem is emailed when
it starts, every hour while it lasts, and once when it clears; every email
lists everything wrong at that moment. `/health` follows the same numbers
while the server runs, so the admin's health panel is never more than five
minutes behind. It cannot report its own server being down, so point an
outside uptime check at `/health` as well. Tests: `python -m unittest
test_monitor`.

**Sizing.** The image defaults to three jobs at once, two cuts of a job at
once, and 2 threads per render. Measured: FFmpeg left to choose its own thread
count took one per host CPU and one render peaked at 913 MB. Capped at 2, a
cut peaks at 263 MB, so a job is about 525 MB at its worst, and three jobs
with two re-cuts and the API is about 2.2 GB. That needs a paid Railway plan.
On a service with 1 GB, set `MAX_CONCURRENT_JOBS=1` and `REFINE_CONCURRENCY=1`.

A job is about two minutes, most of it waiting on the analysis. Three at once
is roughly ninety an hour. Anything beyond that waits, and the dashboard tells
the customer how many are ahead of them.

Railway settings. All of them are set on the service itself, in its Settings
tab, and none in a config file. This folder used to carry a `railway.json`,
which Railway never read (it does not look inside the root directory for one)
and which it stops supporting on 1 January 2027 in any case.

- **Root Directory** `spike`. Railway builds from the `Dockerfile` it finds
  there, and skips a push that only touches the dashboard, so the website can
  ship without restarting the pipeline.
- **Healthcheck Path** `/health`, timeout 120 seconds.
- **Draining** 30 seconds between the stop signal and the kill, which is what
  lets a deploy hand its jobs back to the line.
- **Volume** mounted at `/data`. It holds the analysis cache, which is what
  makes a re-cut cost a fraction of a fresh analysis. No customer's video
  depends on it any more.

Two things the image depends on and would be easy to break:

- **Fonts ship in `fonts/`, not from the system.** Captions are drawn by
  libass, which needs the face as a file. They used to name Arial, which
  exists on Windows and nowhere else. `render.py` copies the bundled font into
  each job folder and points libass at it.
- **The free plan watermark is an image, `assets/watermark.png`**: the logo
  and wordmark on a translucent capsule, laid over the picture by FFmpeg. Its
  source is `assets/watermark.html`, with notes on regenerating it. If the
  image is missing the API reports itself not ready, so a free copy is never
  made without it.

## Files

| File | Role |
|---|---|
| `edl.py` | **The contract**, what planning must produce, and its validation |
| `pipeline.py` | `run()`, the whole pipeline as a function with progress callbacks |
| `api.py` | The HTTP API the dashboard talks to: logins, plans, the waiting line |
| `store.py` | Accounts, tokens and jobs in Supabase, and an in memory stand in for a laptop |
| `storage.py` | Videos in Cloudflare R2, and a folder stand in for a laptop |
| `run_pipeline.py` | CLI wrapper over `run()` |
| `understand.py` | Planning pass 1, the brief: moments, angles, **the strategist prompt** |
| `plan.py` | Planning pass 2, storylines from moments, guardrails, **the editor prompt** |
| `analyze.py` | TwelveLabs visual analysis |
| `transcribe.py` | Whisper + beat reconstruction |
| `ffmpeg_tools.py` | Binary discovery, probing, letterbox detection |
| `render.py` | Filter graph, ASS captions, fades, encode |
| `net.py` | Dependency-free HTTP with retries |
| `monitor.py` | Watches health, failures and the line; emails alerts through Resend |
| `test_monitor.py` | Tests for `monitor.py`, no network needed |
| `config.py` | Env loading and the fingerprint cache |

## Measured results

On a 55s client ad (collagen supplement, talking head, already 9:16):

| Stage | Cost | Time |
|---|---:|---:|
| TwelveLabs analysis | $0.0650 | 76s |
| Whisper transcription | $0.0055 | 6s |
| GPT-4o Mini planning (×3) | $0.0006 | 6s |
| FFmpeg render (×3) | ~$0.0030 | 40s |
| **Total** | **~$0.074** | **~2 min** |

Extrapolated to a 90s video: **~$0.12 against the $0.15 modelled.** TwelveLabs
is 88% of it, exactly as the cost model predicted. Every plan margin holds.

Output: 1080×1920, 30fps, yuv420p, AAC 128k, `+faststart`.

## The bar, and whether we met it

Agreed before looking at any output, so we couldn't rationalise a bad result:

- ✅ **At least 1 of 3 runnable without editing**, client confirmed
- ✅ No mid-word cuts, no cropped faces, captions in sync
- ✅ Under ~3 minutes per video
- ✅ Under ~$0.20 measured

## What we learned that changes the plan

**1. Real creative is full of baked-in bars.** One test source was a 9:16 video
exported inside a 1280×720 landscape box. Reframing without stripping the bars
nests a tiny picture in black inside a blurred backdrop. `detect_content_crop()`
handles it, unioned across five sample points so it never eats real content, 
and it correctly refuses on sources that composite name cards or logos onto the
bars, because those are real pixels.

**2. Crop vs blur cannot be one global setting.** Talking heads want crop;
screen recordings and text-heavy ads are destroyed by it. TwelveLabs makes this
call per video now, which is most of what justifies its cost.

**3. Most ad creative already carries burned-in captions.** Ours stacked a
near-duplicate underneath and looked amateurish. TwelveLabs detects it, so
`--captions auto` decides per video.

**4. Cutting on word boundaries is not enough.** It stops you slicing a word in
half but not a sentence. The first clips felt torn because a cut at 6.3s to 14.2s
started mid-sentence and ended mid-sentence. Fixed by removing the model's
ability to emit timestamps at all, it picks numbered beats instead.

**5. Sentences alone are too coarse.** Real ad copy runs 9 to 13s sentences, so
"pick two" can only produce 20 to 25s, and the punchy 4s hook buried in a
sentence's final clause is unreachable. Splitting on clauses gave 13 choices
instead of 6, and the model immediately found the hook.

**6. Three things make a clip feel finished** rather than extracted: padding
into the silence either side, short audio fades at every splice, and a fade in
and out. The audio fades matter most, the ear hears a hard join before the eye
sees one.

## Two model-wrangling findings

Both cost a round of debugging and both will recur in production.

**Strict JSON schema cannot enforce array length.** There is no `minItems`.
Asked for "an array of exactly three variations", gpt-4o-mini reliably returned
one, and repair rounds saying so did not fix it. Naming three required fields
makes the correct shape the only representable shape.

**A small model cannot hold a global constraint across simultaneous outputs.**
Asked for three variations that must not overlap, it kept opening two on the
strongest beat, even when the error named the offender. Generating one per
call, each told which openings are taken, removes the need to hold the
constraint. Same cost, succeeds first try.

## The open question for production

TwelveLabs is 88% of per-video cost. On this talking-head ad it barely changed
which beats were picked, its value was the framing decision and detecting
on-screen text.

That points at running it **selectively** rather than universally: landscape
sources, where the framing call matters, and sources with sparse speech, where
there is nothing to cut on. If half of uploads can skip it, average cost drops
from ~$0.12 to ~$0.07 per video and every margin improves.

Worth measuring on a montage-style ad with little dialogue before deciding.

## Carrying this into the backend

- `edl.py` is the contract the Celery render task consumes unchanged.
- The fingerprint cache becomes the `analyse-once-reuse` rule the cost model
  depends on, TwelveLabs re-bills full video minutes on every call.
- Every API response carries usage; those become the `api_usage` rows the admin
  panel needs (see `docs/backend-architecture.md` §6). If they aren't written at
  pipeline time, cost-per-video is unrecoverable.
