const fs = require("fs");
const path = require("path");
const { scanMarkets } = require("../lib/automated-market-scan");

async function main() {
  const statePath = path.join(process.cwd(), ".scan-state", "alerts.json");
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
  }

  const result = await scanMarkets({
    endpoint: process.env.AI_SMART_TRADER_API_URL,
    webhookSecret: process.env.TELEGRAM_ALERT_WEBHOOK_SECRET,
    state,
    concurrency: 2
  });

  for (const item of result.results || []) {
    const safe = { ...item };
    delete safe.error;
    process.stdout.write(JSON.stringify(safe) + "\n");
  }

  if (result.state) {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(result.state, null, 2) + "\n");
  }

  process.stdout.write(JSON.stringify({
    success: result.success,
    scanned: result.scanned || 0,
    alertsSent: result.alertsSent || 0,
    failures: result.failures || 0,
    error: result.error || null
  }) + "\n");

  if (!result.success) process.exitCode = 1;
}

main().catch(error => {
  process.stderr.write((error?.message || "Automated scan failed") + "\n");
  process.exitCode = 1;
});
