import { NextRequest, NextResponse } from "next/server";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface ChatRequest {
  message: string;
  history: ChatMessage[];
  stream?: boolean;
}

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5-coder:3b";
const OLLAMA_TIMEOUT_MS = 120_000; // 2 minutes

const SYSTEM_PROMPT = `You are a helpful AI coding assistant. You help developers with:
- Code explanations and debugging
- Best practices and architecture advice  
- Writing clean, efficient code
- Troubleshooting errors
- Code reviews and optimizations

Always provide clear, practical answers. Use proper code formatting when showing examples.`;

// ─── Streaming response ──────────────────────────────────────────────
async function streamAIResponse(messages: ChatMessage[]): Promise<ReadableStream> {
  const fullMessages = [{ role: "system", content: SYSTEM_PROMPT }, ...messages];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);

  const ollamaRes = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      messages: fullMessages,
      stream: true,
      options: {
        temperature: 0.7,
        num_predict: 4096,
        top_p: 0.9,
      },
    }),
    signal: controller.signal,
  });

  if (!ollamaRes.ok) {
    clearTimeout(timeout);
    const errorBody = await ollamaRes.text().catch(() => "");
    throw new Error(
      `Ollama API error (${ollamaRes.status}): ${ollamaRes.statusText}${errorBody ? ` - ${errorBody}` : ""}`
    );
  }

  const ollamaReader = ollamaRes.body!.getReader();
  const decoder = new TextDecoder();

  return new ReadableStream({
    async pull(streamController) {
      try {
        const { done, value } = await ollamaReader.read();
        if (done) {
          clearTimeout(timeout);
          streamController.close();
          return;
        }

        const chunk = decoder.decode(value, { stream: true });
        // Ollama streams newline-delimited JSON objects
        const lines = chunk.split("\n").filter((line) => line.trim());

        for (const line of lines) {
          try {
            const parsed = JSON.parse(line);
            if (parsed.message?.content) {
              // SSE format: send each token delta
              const sseData = JSON.stringify({
                token: parsed.message.content,
                done: parsed.done || false,
              });
              streamController.enqueue(
                new TextEncoder().encode(`data: ${sseData}\n\n`)
              );
            }
            if (parsed.done) {
              // Send final event with metadata
              const finalData = JSON.stringify({
                token: "",
                done: true,
                model: parsed.model || OLLAMA_MODEL,
                total_duration: parsed.total_duration,
                eval_count: parsed.eval_count,
              });
              streamController.enqueue(
                new TextEncoder().encode(`data: ${finalData}\n\n`)
              );
            }
          } catch {
            // Skip malformed JSON chunks
          }
        }
      } catch (error: unknown) {
        clearTimeout(timeout);
        if (error instanceof Error && error.name === "AbortError") {
          const errData = JSON.stringify({
            error: `AI model timed out after ${OLLAMA_TIMEOUT_MS / 1000}s.`,
            done: true,
          });
          streamController.enqueue(
            new TextEncoder().encode(`data: ${errData}\n\n`)
          );
        }
        streamController.close();
      }
    },
    cancel() {
      clearTimeout(timeout);
      ollamaReader.cancel();
      controller.abort();
    },
  });
}

// ─── Non-streaming response (fallback) ───────────────────────────────
async function generateAIResponse(messages: ChatMessage[]): Promise<string> {
  const fullMessages = [{ role: "system", content: SYSTEM_PROMPT }, ...messages];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);

  try {
    const response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages: fullMessages,
        stream: false,
        options: {
          temperature: 0.7,
          num_predict: 4096,
          top_p: 0.9,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      throw new Error(
        `Ollama API error (${response.status}): ${response.statusText}${errorBody ? ` - ${errorBody}` : ""}`
      );
    }

    const data = await response.json();
    if (!data.message?.content) {
      throw new Error("No response from AI model");
    }
    return data.message.content.trim();
  } catch (error: unknown) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(
        `AI model timed out after ${OLLAMA_TIMEOUT_MS / 1000}s. The model may be loading or your hardware may be slow.`
      );
    }
    console.error("AI generation error:", error);
    throw new Error(error instanceof Error ? error.message : "Failed to generate AI response");
  } finally {
    clearTimeout(timeout);
  }
}

// ─── POST handler ────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    const body: ChatRequest = await req.json();
    const { message, history = [], stream = false } = body;

    // Validate input
    if (!message || typeof message !== "string") {
      return NextResponse.json(
        { error: "Message is required and must be a string" },
        { status: 400 }
      );
    }

    // Validate & trim history
    const validHistory = Array.isArray(history)
      ? history.filter(
          (msg) =>
            msg &&
            typeof msg === "object" &&
            typeof msg.role === "string" &&
            typeof msg.content === "string" &&
            ["user", "assistant"].includes(msg.role)
        )
      : [];

    const recentHistory = validHistory.slice(-6);
    const messages: ChatMessage[] = [
      ...recentHistory,
      { role: "user", content: message },
    ];

    // ── Streaming path ──
    if (stream) {
      const readableStream = await streamAIResponse(messages);
      return new Response(readableStream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    }

    // ── Non-streaming path ──
    const aiResponse = await generateAIResponse(messages);
    return NextResponse.json({
      response: aiResponse,
      model: OLLAMA_MODEL,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Chat API Error:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error";

    // Categorize the error for better client-side handling
    let errorType = "unknown";
    if (errorMessage.includes("timed out")) errorType = "timeout";
    else if (
      errorMessage.includes("ECONNREFUSED") ||
      errorMessage.includes("fetch failed")
    )
      errorType = "connection";
    else if (errorMessage.includes("Ollama API error"))
      errorType = "ollama_error";

    return NextResponse.json(
      {
        error: "Failed to generate AI response",
        errorType,
        details: errorMessage,
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
