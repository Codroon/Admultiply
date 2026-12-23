/* Is the live site up, and is it the right one?

     node scripts/check-live.mjs

   Only opens public pages and the pipeline's health report. It signs in as
   nobody and changes nothing. Each check gets three tries, because one lost
   connection is not an outage. */

const SITE = "https://admultiply.io";

const page = (path, has) => ({
  name: `${path} opens`,
  url: SITE + path,
  test: (res, body) =>
    res.status !== 200 ? `answered ${res.status}` : body.includes(has) ? "" : `does not say "${has}"`,
});

const CHECKS = [
  page("/", "AdMultiply"),
  page("/pricing", "month"),
  page("/login", "AdMultiply"),
  page("/terms", "AdMultiply Limited"),
  page("/privacy", "AdMultiply Limited"),
  page("/refund-policy", "AdMultiply Limited"),
  {
    name: "the dashboard asks a stranger to log in",
    url: `${SITE}/dashboard`,
    test: (res) =>
      res.status >= 300 && res.status < 400 && res.headers.get("location")?.includes("/login")
        ? ""
        : `answered ${res.status} instead of sending them to the login`,
  },
  {
    name: "the admin asks a stranger to log in",
    url: "https://admin.admultiply.io/",
    test: (res) =>
      res.status >= 300 && res.status < 400 && res.headers.get("location")?.includes("/login")
        ? ""
        : `answered ${res.status} instead of sending them to the login`,
  },
  {
    name: "www goes to the main address",
    url: "https://www.admultiply.io/pricing",
    test: (res) =>
      res.headers.get("location") === `${SITE}/pricing` ? "" : `answered ${res.status} instead of sending them on`,
  },
  {
    name: "the video pipeline is healthy",
    url: "https://api.admultiply.io/health",
    test: (res, body) => {
      const bad = Object.entries(JSON.parse(body).checks ?? {}).filter(([, fine]) => !fine);
      if (bad.length) return `not working: ${bad.map(([what]) => what).join(", ")}`;
      return res.status === 200 ? "" : `answered ${res.status}`;
    },
  },
];

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function look({ url, test }) {
  let wrong = "";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
      wrong = test(res, await res.text());
    } catch (e) {
      wrong = `no answer (${e.name})`;
    }
    if (!wrong) return "";
    if (attempt < 3) await pause(5_000);
  }
  return wrong;
}

const results = await Promise.all(CHECKS.map(look));
CHECKS.forEach(({ name }, i) => console.log(results[i] ? `BROKEN  ${name}: ${results[i]}` : `ok      ${name}`));
if (results.some(Boolean)) process.exit(1);
