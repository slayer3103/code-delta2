import { NextResponse } from "next/server";

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5-coder:3b";

export async function GET() {
  try {
    // 1. Check if Ollama server is reachable
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    const healthRes = await fetch(`${OLLAMA_BASE_URL}/`, {
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!healthRes.ok) {
      return NextResponse.json({
        status: "disconnected",
        model: OLLAMA_MODEL,
        error: "Ollama server returned an error",
      });
    }

    // 2. Check if the configured model is available
    const tagsRes = await fetch(`${OLLAMA_BASE_URL}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });

    if (!tagsRes.ok) {
      return NextResponse.json({
        status: "connected",
        model: OLLAMA_MODEL,
        modelAvailable: false,
        error: "Could not fetch model list",
      });
    }

    const tagsData = await tagsRes.json();
    const models: { name: string; size: number; modified_at: string }[] =
      tagsData.models || [];
    const modelAvailable = models.some(
      (m) => m.name === OLLAMA_MODEL || m.name === `${OLLAMA_MODEL}:latest`
    );

    return NextResponse.json({
      status: "connected",
      model: OLLAMA_MODEL,
      modelAvailable,
      availableModels: models.map((m) => m.name),
    });
  } catch (error: unknown) {
    const errorName = error instanceof Error ? error.name : "";
    const errorMessage = error instanceof Error ? error.message : String(error);
    const isTimeout = errorName === "AbortError" || errorName === "TimeoutError";
    return NextResponse.json({
      status: "disconnected",
      model: OLLAMA_MODEL,
      modelAvailable: false,
      error: isTimeout
        ? "Ollama server is not responding (timeout)"
        : errorMessage?.includes("ECONNREFUSED")
          ? "Ollama is not running. Start it with 'ollama serve'"
          : `Connection failed: ${errorMessage}`,
    });
  }
}
