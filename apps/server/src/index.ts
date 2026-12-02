import path from "node:path";

import cors from "cors";
import express from "express";
import {
  isProviderScope,
  PROVIDER_CAPABILITIES,
  type ProviderId,
  type UsageOverview,
} from "@tokenmeter/core/models";
import { mergeProviderOverviews, summariseUsageSessions } from "@tokenmeter/core/usage";
import {
  DEFAULT_ANTIGRAVITY_ROOT_DIR,
  getAntigravityOverviewData,
} from "@tokenmeter/core/antigravity";
import {
  DEFAULT_CODEX_SESSIONS_DIR,
  getCodexOverviewData,
} from "@tokenmeter/core/codex";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const codexRootPath = path.resolve(
  process.env.TOKENMETER_CODEX_ROOT ?? DEFAULT_CODEX_SESSIONS_DIR,
);

const antigravityRootPath = path.resolve(
  process.env.TOKENMETER_ANTIGRAVITY_ROOT ?? DEFAULT_ANTIGRAVITY_ROOT_DIR,
);

app.use(cors());
app.use(express.json());

async function readProviderOverview(provider: ProviderId, limit: number) {
  const isCodex = provider === "codex";
  const sessionsDir = isCodex ? codexRootPath : antigravityRootPath;
  const getOverviewData = isCodex ? getCodexOverviewData : getAntigravityOverviewData;
  const data = await getOverviewData({ limit, rootDir: sessionsDir });
  return { provider, sessionsDir, ...data };
}

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "tokenmeter-server",
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/providers/:provider/overview", async (req, res) => {
  const { provider } = req.params;
  if (!isProviderScope(provider)) {
    res.status(400).json({ error: `Unknown provider: ${provider}` });
    return;
  }

  const limit = Math.max(
    1,
    Math.min(25, Number.parseInt(String(req.query.limit ?? "12"), 10) || 12),
  );

  try {
    if (provider === "all") {
      const overviews = await Promise.all([
        readProviderOverview("codex", limit),
        readProviderOverview("antigravity", limit),
      ]);
      res.json(mergeProviderOverviews(overviews, limit));
      return;
    }

    const overviewData = await readProviderOverview(provider, limit);
    const summary = summariseUsageSessions(
      overviewData.sessions,
      overviewData.dailyUsage,
    );

    const overview: UsageOverview = {
      provider,
      capabilities: PROVIDER_CAPABILITIES[provider],
      generatedAt: new Date().toISOString(),
      sessionsDir: overviewData.sessionsDir,
      ...summary,
    };
    res.json(overview);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown server error";

    res.status(500).json({
      provider,
      generatedAt: new Date().toISOString(),
      error: message,
    });
  }
});

app.listen(port, () => {
  console.log(`TokenMeter server listening on http://localhost:${port}`);
});
