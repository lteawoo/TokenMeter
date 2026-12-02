import { createReadStream, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import type { DailyUsageSummary, SessionSummary } from "./models.js";
import {
  addDailyUsage,
  addUsage,
  aggregateDailyUsage,
  formatLocalDateKey,
  toUsageNumber,
  ZERO_USAGE,
} from "./usage.js";

const TRANSCRIPT_PARSE_BATCH_SIZE = 8;

export const DEFAULT_ANTIGRAVITY_ROOT_DIR = path.join(
  os.homedir(),
  ".gemini",
  "antigravity-cli",
);

type ConversationMetadata = {
  conversation_id: string;
  workspace_uris: string | null;
  parent_conversation_id: string | null;
  status: string | null;
};

type TranscriptEvent = {
  type?: string;
  created_at?: string;
  input_tokens?: number;
  cache_read_tokens?: number;
  output_tokens?: number;
  model?: string;
};

async function readConversationMetadata(rootDir: string) {
  const metadata = new Map<string, ConversationMetadata>();
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(path.join(rootDir, "conversation_summaries.db"), {
      readOnly: true,
    });
    try {
      const rows = db.prepare(
        "SELECT conversation_id, workspace_uris, parent_conversation_id, status FROM conversation_summaries",
      ).all() as ConversationMetadata[];
      for (const row of rows) {
        metadata.set(row.conversation_id, row);
      }
    } finally {
      db.close();
    }
  } catch {
    // Transcripts are also usable without metadata.
  }

  return metadata;
}

function getWorkspacePath(workspaceUris: string | null | undefined) {
  if (!workspaceUris) {
    return null;
  }

  try {
    const uris: unknown = JSON.parse(workspaceUris);
    const uri = Array.isArray(uris)
      ? uris.find((value): value is string => typeof value === "string" && value.startsWith("file://"))
      : undefined;
    return uri ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
}

async function parseConversation(
  brainDir: string,
  id: string,
  metadata: ConversationMetadata | undefined,
  now: number,
) {
  const fileName = "transcript.jsonl";
  const filePath = path.join(brainDir, id, ".system_generated", "logs", fileName);
  const stat = await fs.stat(filePath).catch(() => null);
  if (!stat?.isFile()) {
    return null;
  }

  const cwd = getWorkspacePath(metadata?.workspace_uris);
  const summary: SessionSummary = {
    provider: "antigravity",
    id,
    filePath,
    fileName,
    cwd,
    model: null,
    effort: null,
    updatedAt: stat.mtime.toISOString(),
    totalUsage: null,
    lastUsage: null,
    primaryRateLimit: null,
    secondaryRateLimit: null,
    status: "idle",
  };

  const dailyUsage = new Map<string, DailyUsageSummary>();
  let updatedAtMs = Number.NEGATIVE_INFINITY;
  let lastUsageAtMs = Number.NEGATIVE_INFINITY;
  const input = createReadStream(filePath, { encoding: "utf8" });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });

  for await (const line of lines) {
    let event: TranscriptEvent | null;
    try {
      event = JSON.parse(line) as TranscriptEvent | null;
    } catch {
      continue;
    }
    if (!event) {
      continue;
    }

    const timestamp = typeof event.created_at === "string" ? Date.parse(event.created_at) : NaN;
    if (Number.isFinite(timestamp)) {
      updatedAtMs = Math.max(updatedAtMs, timestamp);
    }

    if (event.type !== "PLANNER_RESPONSE") {
      continue;
    }

    const stepTime = Number.isFinite(timestamp) ? timestamp : stat.mtimeMs;
    updatedAtMs = Math.max(updatedAtMs, stepTime);
    const inputTokens = toUsageNumber(event.input_tokens);
    const cachedInputTokens = toUsageNumber(event.cache_read_tokens);
    const outputTokens = toUsageNumber(event.output_tokens);
    const usage = {
      inputTokens,
      cachedInputTokens,
      outputTokens,
      reasoningOutputTokens: 0,
      totalTokens: inputTokens + cachedInputTokens + outputTokens,
    };

    summary.totalUsage = addUsage(summary.totalUsage ?? ZERO_USAGE, usage);
    if (stepTime >= lastUsageAtMs) {
      lastUsageAtMs = stepTime;
      summary.lastUsage = usage;
      summary.model = typeof event.model === "string" ? event.model : summary.model;
    }
    addDailyUsage(dailyUsage, {
      model: typeof event.model === "string" ? event.model : null,
      provider: "antigravity",
      date: formatLocalDateKey(new Date(stepTime)),
      cwd,
      filePath,
      usage,
    });
  }

  if (Number.isFinite(updatedAtMs)) {
    summary.updatedAt = new Date(updatedAtMs).toISOString();
  }
  if (
    metadata?.status === "CASCADE_RUN_STATUS_RUNNING" ||
    now - Date.parse(summary.updatedAt) < 15 * 60 * 1000
  ) {
    summary.status = "active";
  }

  return { summary, dailyUsage: Array.from(dailyUsage.values()) };
}

function getRootConversationId(
  id: string,
  metadata: Map<string, ConversationMetadata>,
  sessions: Map<string, SessionSummary>,
) {
  const visited = new Set([id]);
  let root = id;
  let parent = metadata.get(id)?.parent_conversation_id;
  while (parent) {
    if (visited.has(parent)) {
      return id;
    }
    visited.add(parent);
    if (sessions.has(parent)) {
      root = parent;
    }
    parent = metadata.get(parent)?.parent_conversation_id;
  }
  return root;
}

export async function getAntigravityOverviewData(options?: {
  limit?: number;
  rootDir?: string;
}): Promise<{ sessions: SessionSummary[]; dailyUsage: DailyUsageSummary[] }> {
  const rootDir = path.resolve(options?.rootDir ?? DEFAULT_ANTIGRAVITY_ROOT_DIR);
  const isBrainDir = path.basename(rootDir) === "brain";
  const brainDir = isBrainDir ? rootDir : path.join(rootDir, "brain");
  const entries = await fs.readdir(brainDir, { withFileTypes: true }).catch(() => []);
  if (entries.length === 0) {
    return { sessions: [], dailyUsage: [] };
  }

  const metadata = await readConversationMetadata(isBrainDir ? path.dirname(rootDir) : rootDir);
  const now = Date.now();
  const directories = entries.filter((entry) => entry.isDirectory());
  const sessions = new Map<string, SessionSummary>();
  const dailyUsage: DailyUsageSummary[] = [];

  for (let index = 0; index < directories.length; index += TRANSCRIPT_PARSE_BATCH_SIZE) {
    const batch = await Promise.all(
      directories.slice(index, index + TRANSCRIPT_PARSE_BATCH_SIZE).map(({ name }) =>
        parseConversation(brainDir, name, metadata.get(name), now).catch(() => null),
      ),
    );

    for (const conversation of batch) {
      if (conversation) {
        sessions.set(conversation.summary.id, conversation.summary);
        dailyUsage.push(...conversation.dailyUsage);
      }
    }
  }

  const roots = new Map<string, SessionSummary>();
  for (const session of sessions.values()) {
    const rootId = getRootConversationId(session.id, metadata, sessions);
    const root = roots.get(rootId) ?? { ...(sessions.get(rootId) ?? session) };
    roots.set(rootId, root);
    if (rootId === session.id) {
      continue;
    }

    if (session.totalUsage) {
      root.totalUsage = addUsage(root.totalUsage ?? ZERO_USAGE, session.totalUsage);
    }
    if (session.updatedAt > root.updatedAt) {
      root.updatedAt = session.updatedAt;
    }
    if (session.status === "active") {
      root.status = "active";
    }
  }

  return {
    sessions: Array.from(roots.values())
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id))
      .slice(0, options?.limit ?? 12),
    dailyUsage: aggregateDailyUsage(dailyUsage),
  };
}
