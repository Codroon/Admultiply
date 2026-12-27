/* A stand in for the video pipeline, for the browser tests.

   It speaks the same contract as spike/api.py and does none of the work:
   nothing is analysed, nothing is spent, and every upload becomes three cuts
   within about three seconds. How it behaves is chosen by the name of the
   file that was uploaded:

     blip.mp4      the first two requests for a video fail, then all is well
     no-mp4.mp4    the MP4s never load, the open copies do
     dead.mp4      nothing loads, until POST /fix/<job> says otherwise
     two.mp4       two cuts and the reason there is no third
     short.mp4     refused, as too short to cut
     anything else works */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 8901;
const HOME = `http://localhost:${PORT}`;
const MEDIA = path.join(path.dirname(fileURLToPath(import.meta.url)), "media");
const TYPES = { ".mp4": "video/mp4", ".webm": "video/webm", ".jpg": "image/jpeg" };
const OPEN = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };

const jobs = new Map();
const PURPOSES = ["The hook", "The problem", "Straight to the point"];
const NOTE = "We made two cuts from this ad. A third would have repeated what is already in these.";

function json(res, status, body) {
  res.writeHead(status, { ...OPEN, "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

/** With byte ranges, which Safari will not play a video without. */
function file(req, res, name) {
  const full = path.join(MEDIA, name);
  const { size } = fs.statSync(full);
  const head = { ...OPEN, "Accept-Ranges": "bytes", "Content-Type": TYPES[path.extname(name)] };
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size) {
    res.writeHead(416, { ...head, "Content-Range": `bytes */${size}` });
    return res.end();
  }
  res.writeHead(range ? 206 : 200, {
    ...head,
    "Content-Length": end - start + 1,
    ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
  });
  const stream = fs.createReadStream(full, { start, end });
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

function cut(id, i) {
  const version = {
    n: 1,
    title: `Cut ${i + 1}`,
    logline: "Opens on the strongest moment.",
    // Signed afresh each time it is asked, as the real links are.
    url: `${HOME}/files/${id}/${i}.mp4?sig=${Math.random()}`,
    poster: `${HOME}/files/${id}/poster.jpg`,
    duration_s: 8,
    instruction: null,
    download_preview: `${HOME}/files/${id}/${i}.mp4`,
    marked: true,
  };
  return {
    ...version,
    id: `${id}_v${i}`,
    strategy: PURPOSES[i],
    status: "ready",
    versions: [version],
    active: 0,
    refines_used: 0,
  };
}

function view(id) {
  const job = jobs.get(id);
  const two = job.name === "two.mp4";
  const slots = two ? [0, 1] : [0, 1, 2];
  const age = (Date.now() - job.at) / 1000;
  const stage = age < 1 ? "analyzing" : age < 3 ? "rendering" : "ready";
  return {
    id,
    stage,
    detail: "Working",
    file_name: job.name,
    error: null,
    category: "lifestyle",
    product: "a test",
    planned: slots.map((i) => ({
      strategy: PURPOSES[i],
      title: `Cut ${i + 1}`,
      logline: "Opens on the strongest moment.",
    })),
    variations: slots.map((i) =>
      stage === "ready" || (stage === "rendering" && age > 1.5 + i * 0.4) ? cut(id, i) : null
    ),
    warnings: [],
    note: two ? NOTE : "",
    source_s: 26,
  };
}

function upload(req, res) {
  const parts = [];
  req.on("data", (d) => parts.push(d));
  req.on("end", () => {
    const body = Buffer.concat(parts).toString("latin1");
    const field = (name) => new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(body)?.[1];
    const id = field("id");
    const name = /filename="([^"]+)"/.exec(body)?.[1] ?? "";
    if (name === "short.mp4") {
      return json(res, 422, { detail: "That video is 9 seconds long. The minimum is 15 seconds." });
    }
    jobs.set(id, { at: Date.now(), name, dropped: 0, openCopy: field("open_copy") === "true" });
    json(res, 200, view(id));
  });
}

http
  .createServer((req, res) => {
    const [what, id, third, index] = new URL(req.url, HOME).pathname.split("/").filter(Boolean);
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...OPEN, "Access-Control-Allow-Methods": "*" });
      return res.end();
    }
    if (what === "health") return json(res, 200, { ok: true });
    if (what === "jobs" && !id && req.method === "POST") return upload(req, res);

    const job = jobs.get(id);
    if (!job) return json(res, 404, { detail: "No such job" });

    // For the tests: what the pipeline was asked for, and a repair.
    if (what === "seen") return json(res, 200, job);
    if (what === "fix") {
      job.name = "ad.mp4";
      return json(res, 200, job);
    }

    // POST /jobs/<id>/variations/<index>/open/<n>
    if (what === "jobs" && third === "variations") {
      return setTimeout(() => {
        if (job.name === "dead.mp4") json(res, 500, { detail: "Not today" });
        else json(res, 200, { url: `${HOME}/files/${id}/${index}.webm?sig=1` });
      }, 800);
    }
    if (what === "jobs") return json(res, 200, view(id));

    if (what === "files" && third === "poster.jpg") return file(req, res, "poster.jpg");
    if (what === "files") {
      const mp4 = third.endsWith(".mp4");
      const down =
        mp4 &&
        (job.name === "dead.mp4" ||
          job.name === "no-mp4.mp4" ||
          (job.name === "blip.mp4" && ++job.dropped <= 2));
      if (down) {
        res.writeHead(503, OPEN);
        return res.end();
      }
      return file(req, res, mp4 ? "cut.mp4" : "cut.webm");
    }
    json(res, 404, { detail: "No such page" });
  })
  .listen(PORT, () => console.log(`stand in pipeline on ${HOME}`));
