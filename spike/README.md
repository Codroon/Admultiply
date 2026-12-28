# The video pipeline

One finished video ad in, three short vertical ads out, or two when a third
would repeat them. It started as a spike, which is where the folder got its
name, and is what runs in production.

```
video.mp4
   ↓  ffprobe         length, size, sound
   ↓  all at once     one FFmpeg pass   shot changes, loudness, a sheet of frames
   ↓                  Whisper           every word and when it is said
   ↓                  TwelveLabs        notes on the footage (it may fail)
   ↓                  bar detection     black bars around the picture
   ↓  lines.py        our code: the ad divided into numbered lines
   ↓  director.py     THE DIRECTOR: 7 ideas, each a choice of lines
   ↓  at once         THE REVIEWER: which ideas hold up as ads
   ↓                  listen.py: does any cut clip a word
   ↓  director.py     our code: the best set that are truly different
   ↓  subtitles.py    beside all that: a copy without the burnt in subtitles
   ↓  FFmpeg          cut from that copy, join, 9:16, encode
   ↓  check.py        our code: look at every finished file
3 clips + report.json
```

**The model never gives a time.** It picks numbered lines and the order they
play in. Where a line starts and ends is decided here, from the pauses in the
sound and the changes of shot.

## What a customer can count on

| Length of the ad | Clips | Length of each |
|---|---|---|
| about 90 seconds | 3 | 20 to 25 seconds |
| about a minute | 3 | 15 to 20 seconds |
| about 45 seconds | 3 | 12 to 16 seconds |
| about 30 seconds | 3, or 2 when a third would repeat | 8 to 13 seconds |
| 15 to 24 seconds | 2 | 6.5 to 11.5 seconds |
| under 15 seconds | none | refused before a token is used |

The numbers are `LENGTHS`, `THREE_FROM` and `MIN_AD_SECONDS` in `assemble.py`.
The site repeats three of them in `src/lib/clips.ts`, and a test fails when
they stop agreeing. A clip may run up to 2.5 seconds over to finish a sentence.

- **Never the same clip twice.** Clips open on different footage and share no
  more than about a third, a closing line they all end on included.
  `director.choose` picks the set and `edl.validate` checks it again at the
  very end.
- **Whole sentences.** A clip that starts or stops part way through a thought
  is turned down by the reviewer. One whose cut clips a word is caught by
  listening to it.
- **Two clips or nothing.** With fewer than two good ones the job fails with a
  reason, and the token goes back. With two, `note` says why there is no third.
- **Every file is looked at before it is handed over**: its length, its size,
  whether it opens on black, whether it has sound. A bad one is made again once.
- **No subtitles from the ad they uploaded**, on every plan. A subtitle that was
  cut through halfway is what gives a cut up ad away. If taking them out fails,
  the clips are cut with them in: that is worth a warning in the log and not a
  customer without clips.

## Why it works this way

The first version divided the ad at punctuation. In December 2026 a customer
uploaded a 30 second ad whose transcript came back without a single comma or
full stop, so the whole ad was one piece, and the customer was given all of it
three times. What came of that:

- **Punctuation is one hint of three.** `lines.py` also divides at pauses and at
  shot changes, and no line may run past `MAX_LINE`. When the marks are missing
  a small model puts them in, and only its marks are used, never its words.
- **Whisper's times are not cut points.** It counts the pause before a word as
  part of the word, up to half a second early. The cut goes in the quiet part of
  the pause, found from the loudness.
- **Difference is arithmetic.** A model asked for three different clips will
  say it made them. So it writes more ideas than are needed and the code
  chooses.
- **The reviewer does not see the director's reasons.** It gets what a viewer
  gets. It judges the cutting only: the words are the client's own.
- **An ad where nobody speaks** is divided at its shots. The reviewer's
  "still stirring when it ends" is then a reason to prefer another clip and not
  to turn one away, because a shot always ends in the middle of something.
- **TwelveLabs is a help and not a need.** The director sees a frame for every
  second. The notes add what movement shows and a still does not. If it is down,
  jobs carry on.

## Taking the subtitles out

They are part of the picture, so what was behind them has to be drawn again.
`subtitles.py` does that on this server. No other company sees the ad for it.

1. **Find them.** RapidOCR reads frames, and what it reads is compared with what
   is being said at that moment. **Only spoken words come off.** A headline
   nobody says, a handle, a price and the brand on the product stay.
2. **Learn their style once**, from the whole ad: light or dark letters, their
   colour, an outline, a box behind them. That is what tells a subtitle from the
   same word printed on a bottle.
3. **Use what was really there.** The words change and the place behind them is
   in plain sight for a moment before or after. Those pixels are used first.
4. **Draw the rest.** LaMa draws a frame a second, more where it moves, and the
   ones between are carried along with the movement.
5. **Put back only the letters.** Every other pixel keeps its own value.

An ad without subtitles costs a few seconds of looking and is left alone. One
with them is done once, and the copy is kept in the cache for re-cuts.

What it cannot do: bring back print that a subtitle covered the whole time, on
the label of a product for example. That comes out smooth, and can look smudged.

It needs the drawing model, 205 MB, and three packages. The image has them. On a
laptop, once:

```bash
pip install torch==2.9.1 --index-url https://download.pytorch.org/whl/cpu
pip install -r spike/requirements.txt
pip install --no-deps rapidocr-onnxruntime==1.4.4     # needs Python 3.12 or older
cd spike && python subtitles.py fetch
```

Without them everything else still works, and clips keep the ad's subtitles.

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
python spike/run_pipeline.py <video> --retranscribe   # listen again, not from the cache
python spike/run_pipeline.py <video> --reanalyze      # ask TwelveLabs again
```

Output and `report.json` land in `spike/output/`. It prints the lines, every
idea and what became of it, how much the clips share, and what each question
cost. Each run asks the director afresh; reading the ad comes from the cache.

Tests, none of which use the network or cost anything:

```bash
cd spike && python -m unittest discover --pattern "test_*.py"
```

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
| `OPENAI_API_KEY` | yes | listening, directing and reviewing |
| `TWELVELABS_API_KEY` | yes | notes on the footage |
| `ALLOWED_ORIGINS` | yes | comma separated origins the dashboard is served from. A `*` matches one label, so `https://admultiply-*-mujtaba-s-projects6.vercel.app` covers every Vercel preview build |
| `DATA_DIR` | set by the image | working files and the analysis cache; mount the volume here |
| `MAX_UPLOAD_MB` | no | largest source accepted, default 500 |
| `MAX_SOURCE_SECONDS` | no | longest source accepted, default 90 |
| `MAX_CONCURRENT_JOBS` | set by the image | jobs worked on at once, the rest wait in line |
| `MAX_ACTIVE_PER_USER` | no | jobs one customer may have in flight, default 2 |
| `MAX_JOBS_PER_HOUR` | no | uploads accepted per hour, everyone together, default 60 |
| `REFINE_CONCURRENCY` | set by the image | re-cuts worked on at once |
| `RENDER_WORKERS` | set by the image | cuts of one job rendered at once |
| `SUBTITLE_WORKERS` | set by the image | stretches of an ad that subtitles are taken out of at once |
| `SUBTITLE_THREADS` | set by the image | threads for each of those |
| `LAMA_MODEL` | set by the image | where the drawing model is |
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
once, and 2 threads per render. Left to choose its own thread count FFmpeg takes
one per host CPU, and one render peaked at 913 MB. Measured in December 2026 with
the 2 threads and a 1080x1920 phone video: a cut peaks at about 400 MB, so a job
is about 800 MB at its worst, and three jobs with two re-cuts and the API are
about 3.5 GB. That needs a paid Railway plan. On a service with 1 GB, set
`MAX_CONCURRENT_JOBS=1`, `RENDER_WORKERS=1` and `REFINE_CONCURRENCY=1`. With a 4K
upload a cut peaks at about 660 MB.

Taking subtitles out comes on top: a program of its own, one ad at a time however
many jobs there are, that is gone when it is done and gives its memory back.
With the image's 6 stretches at once it peaked at 3.3 GB for a 30 second ad in
1080x1920. It steps aside for everything else, and is the first to be stopped if
the memory runs out, which costs an ad its clean copy and nothing more. On a small
service set `SUBTITLE_WORKERS=1`.

The picture of every shot is its own input to FFmpeg, opened where that shot is.
Keep it that way: with one input for all, a cut that opens on a late line held
every earlier frame in memory, 3 GB of them.

A job is about a minute, most of it waiting on the models. Three at once is
well over ninety an hour. Anything beyond that waits, and the dashboard tells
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
| `edl.py` | **The contract** between deciding and rendering, and the last check on it |
| `pipeline.py` | `run()`, the whole pipeline as a function with progress callbacks |
| `api.py` | The HTTP API the dashboard talks to: logins, plans, the waiting line |
| `store.py` | Accounts, tokens and jobs in Supabase, and an in memory stand in for a laptop |
| `storage.py` | Videos in Cloudflare R2, and a folder stand in for a laptop |
| `run_pipeline.py` | CLI wrapper over `run()` |
| `look.py` | One pass over the ad: shot changes, loudness, the sheet of frames |
| `transcribe.py` | Whisper: the words and their times |
| `analyze.py` | TwelveLabs: notes on the footage |
| `lines.py` | Divides the ad into the numbered lines clips are built from |
| `director.py` | Ideas, review, choosing and re-cuts. **All the prompts are here** |
| `assemble.py` | An idea turned into exact cuts, and how alike two clips are |
| `listen.py` | Plays the edges of a cut to Whisper and moves one that clips a word |
| `subtitles.py` | Takes burnt in subtitles out of the picture |
| `check.py` | Looks at a finished file before a customer does |
| `ai.py` | Asks OpenAI, with a second model when the first does not answer |
| `ffmpeg_tools.py` | Finding FFmpeg, probing, black bars |
| `render.py` | Joins, 9:16, captions, encode |
| `net.py` | Dependency-free HTTP with retries |
| `monitor.py` | Watches health, failures and the line; emails alerts through Resend |
| `test_*.py` | Tests, no network needed |
| `config.py` | Env loading and the fingerprint cache |

## Measured

December 2026, on a laptop, with nothing cached from OpenAI:

| Ad | Clips | Models | Time |
|---|---|---:|---:|
| 30 s, talking, no punctuation in the transcript | 3 | $0.04 | 40 s |
| 61 s, nobody speaks | 3 | $0.04 | 48 s |
| 17 s, nobody speaks | 2 | $0.03 | 30 s |
| 90 s, talking | 3 | $0.09 | 80 s |

An ad with subtitles in the picture takes longer. On the same laptop, with six
cores, they were out of a 30 second ad in about 100 seconds and out of a 55 second
one in 140, side by side with the planning. It costs no more than the processor.

TwelveLabs comes on top, at $0.0712 a minute of video. `report.json`, and the
job's row in the database, carry the cost and the seconds of every single call.

## Good to know

- **Real ads are full of baked in bars.** A tall video exported inside a wide
  box, reframed as it is, ends up as a tiny picture inside a blurred one.
  `detect_content_crop()` finds the bars from five points in the ad, and leaves
  them alone when a logo or a name card sits on them.
- **Filling a tall screen is decided per ad.** A talking head can be cropped. A
  screen recording cannot, and gets a blurred backdrop.
- **Most ads already have captions in the picture.** They are taken out, see
  above. Ours are off unless the customer asks, and go clear of any that stayed.
- **A re-cut costs a few cents**, because everything known about the ad is in
  the cache for as long as the server has it.
