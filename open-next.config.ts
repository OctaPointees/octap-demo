import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Every store page reads live data (`dynamic = "force-dynamic"`), so nothing is cached between
// requests and no R2 incremental cache is needed.
export default defineCloudflareConfig({});
