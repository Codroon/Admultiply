import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

/* How the site is packed for Cloudflare.

   Every page is either built once per release or made fresh for whoever asks.
   Nothing is rebuilt in between, so the built pages can sit next to the
   images as plain files, with no storage bucket or queue to look after. */
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
