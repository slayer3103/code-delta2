"use client";

import type React from "react";
import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

import {
    Loader2,
    Send,
    User,
    Copy,

    X,

    Code,
    Sparkles,
    MessageSquare,
    RefreshCw,

    Settings,
    Zap,
    Brain,

    Search,
    Filter,
    Download,
    Paperclip,
    StopCircle,
    RotateCw,
    AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import {
    TooltipProvider,
} from "@/components/ui/tooltip";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import "katex/dist/katex.min.css";
import Image from "next/image";

interface ChatMessage {
    role: "user" | "assistant";
    content: string;
    id: string;
    timestamp: Date;
    type?: "chat" | "code_review" | "suggestion" | "error_fix" | "optimization";
    tokens?: number;
    model?: string;
    isStreaming?: boolean;
    isError?: boolean;
    errorType?: string;
}

interface EditorContext {
    fileName: string;
    content: string;
    language: string;
}

interface AIChatSidePanelProps {
    isOpen: boolean;
    onClose: () => void;
    editorContext?: EditorContext;
}

const MessageTypeIndicator: React.FC<{
    type?: string;
    model?: string;
    tokens?: number;
}> = ({ type, model, tokens }) => {
    const getTypeConfig = (type?: string) => {
        switch (type) {
            case "code_review":
                return { icon: Code, color: "text-blue-400", label: "Code Review" };
            case "suggestion":
                return {
                    icon: Sparkles,
                    color: "text-purple-400",
                    label: "Suggestion",
                };
            case "error_fix":
                return { icon: RefreshCw, color: "text-red-400", label: "Error Fix" };
            case "optimization":
                return { icon: Zap, color: "text-yellow-400", label: "Optimization" };
            default:
                return { icon: MessageSquare, color: "text-zinc-400", label: "Chat" };
        }
    };

    const config = getTypeConfig(type);
    const Icon = config.icon;

    return (
        <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1">
                <Icon className={cn("h-3 w-3", config.color)} />
                <span className={cn("text-xs font-medium", config.color)}>
                    {config.label}
                </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-zinc-500">
                {model && <span>{model}</span>}
                {tokens && <span>{tokens} tokens</span>}
            </div>
        </div>
    );
};

export const AIChatSidePanel: React.FC<AIChatSidePanelProps> = ({
    isOpen,
    onClose,
    editorContext,
}) => {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const [isStreaming, setIsStreaming] = useState(false);
    const [chatMode, setChatMode] = useState<
        "chat" | "review" | "fix" | "optimize"
    >("chat");
    const [searchTerm, setSearchTerm] = useState("");
    const [filterType, setFilterType] = useState<string>("all");
    const [autoSave, setAutoSave] = useState(true);
    const [model, setModel] = useState<string>("qwen2.5-coder:3b");
    const [attachFile, setAttachFile] = useState(false);

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const abortControllerRef = useRef<AbortController | null>(null);

    const scrollToBottom = () => {
        if (messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
        }
    };

    useEffect(() => {
        const timeoutId = setTimeout(() => {
            scrollToBottom();
        }, 100);
        return () => clearTimeout(timeoutId);
    }, [messages, isLoading]);

    const getChatModePrompt = (mode: string, content: string) => {
        switch (mode) {
            case "review":
                return `Please review this code and provide detailed suggestions for improvement, including performance, security, and best practices:\n\n**Request:** ${content}`;
            case "fix":
                return `Please help fix issues in this code, including bugs, errors, and potential problems:\n\n**Problem:** ${content}`;
            case "optimize":
                return `Please analyze this code for performance optimizations and suggest improvements:\n\n**Code to optimize:** ${content}`;
            default:
                return content
        }
    };

    const stopStreaming = useCallback(() => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }
        setIsStreaming(false);
        setIsLoading(false);
        // Mark the streaming message as complete
        setMessages((prev) =>
            prev.map((msg) =>
                msg.isStreaming ? { ...msg, isStreaming: false } : msg
            )
        );
    }, []);

    const retryLastMessage = useCallback(() => {
        // Find the last user message
        const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
        if (lastUserMsg) {
            // Remove the last error/assistant message
            setMessages((prev) => {
                const lastIdx = prev.length - 1;
                if (lastIdx >= 0 && prev[lastIdx].role === "assistant") {
                    return prev.slice(0, lastIdx);
                }
                return prev;
            });
            setInput(lastUserMsg.content);
        }
    }, [messages]);

    const handleSendMessage = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!input.trim() || isLoading) return;

        const messageType =
            chatMode === "chat"
                ? "chat"
                : chatMode === "review"
                    ? "code_review"
                    : chatMode === "fix"
                        ? "error_fix"
                        : "optimization";

        // Build the message content, optionally including file context
        let messageContent = input.trim();
        if (attachFile && editorContext) {
            // Truncate file content to avoid overwhelming the 3B model
            const truncatedContent = editorContext.content.length > 3000
                ? editorContext.content.substring(0, 3000) + "\n... (truncated)"
                : editorContext.content;
            messageContent = `${messageContent}\n\n**File:** \`${editorContext.fileName}\` (${editorContext.language})\n\`\`\`${editorContext.language}\n${truncatedContent}\n\`\`\``;
        }

        const newMessage: ChatMessage = {
            role: "user",
            content: input.trim(),
            timestamp: new Date(),
            id: Date.now().toString(),
            type: messageType,
        };

        setMessages((prev) => [...prev, newMessage]);
        setInput("");
        setIsLoading(true);

        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
            const contextualMessage = getChatModePrompt(chatMode, messageContent);

            const response = await fetch("/api/chat", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    message: contextualMessage,
                    history: messages.slice(-10).map((msg) => ({
                        role: msg.role,
                        content: msg.content,
                    })),
                    stream: true,
                    mode: chatMode,
                    model,
                }),
                signal: controller.signal,
            });

            if (!response.ok) {
                // Try to parse error details from the response
                const errorData = await response.json().catch(() => ({
                    error: "Failed to generate AI response",
                    errorType: "unknown",
                    details: `Server error (${response.status})`,
                }));

                const errorMessage = getErrorMessage(
                    errorData.errorType,
                    errorData.details
                );

                setMessages((prev) => [
                    ...prev,
                    {
                        role: "assistant",
                        content: errorMessage,
                        timestamp: new Date(),
                        id: Date.now().toString(),
                        isError: true,
                        errorType: errorData.errorType,
                    },
                ]);
                return;
            }

            // Check if streaming response (SSE)
            const contentType = response.headers.get("content-type") || "";
            if (contentType.includes("text/event-stream")) {
                // ── Streaming path ──
                setIsStreaming(true);
                const assistantMsgId = Date.now().toString();

                setMessages((prev) => [
                    ...prev,
                    {
                        role: "assistant",
                        content: "",
                        timestamp: new Date(),
                        id: assistantMsgId,
                        type: messageType,
                        model: model,
                        isStreaming: true,
                    },
                ]);

                const reader = response.body!.getReader();
                const decoder = new TextDecoder();
                let fullContent = "";

                try {
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;

                        const chunk = decoder.decode(value, { stream: true });
                        const lines = chunk.split("\n").filter((l) => l.startsWith("data: "));

                        for (const line of lines) {
                            try {
                                const data = JSON.parse(line.slice(6)); // Remove "data: " prefix

                                if (data.error) {
                                    // Error during streaming
                                    setMessages((prev) =>
                                        prev.map((msg) =>
                                            msg.id === assistantMsgId
                                                ? {
                                                    ...msg,
                                                    content: data.error,
                                                    isStreaming: false,
                                                    isError: true,
                                                    errorType: "stream_error",
                                                }
                                                : msg
                                        )
                                    );
                                    break;
                                }

                                if (data.token) {
                                    fullContent += data.token;
                                    setMessages((prev) =>
                                        prev.map((msg) =>
                                            msg.id === assistantMsgId
                                                ? { ...msg, content: fullContent }
                                                : msg
                                        )
                                    );
                                }

                                if (data.done) {
                                    setMessages((prev) =>
                                        prev.map((msg) =>
                                            msg.id === assistantMsgId
                                                ? {
                                                    ...msg,
                                                    isStreaming: false,
                                                    model: data.model || model,
                                                    tokens: data.eval_count,
                                                }
                                                : msg
                                        )
                                    );
                                }
                            } catch {
                                // Skip malformed JSON
                            }
                        }
                    }
                } catch (err: unknown) {
                    if (err instanceof Error && err.name === "AbortError") {
                        // User stopped generating
                        setMessages((prev) =>
                            prev.map((msg) =>
                                msg.id === assistantMsgId
                                    ? {
                                        ...msg,
                                        content: fullContent + "\n\n*— Generation stopped by user*",
                                        isStreaming: false,
                                    }
                                    : msg
                            )
                        );
                    }
                }
            } else {
                // ── Non-streaming fallback ──
                const data = await response.json();

                setMessages((prev) => [
                    ...prev,
                    {
                        role: "assistant",
                        content: data.response,
                        timestamp: new Date(),
                        id: Date.now().toString(),
                        type: messageType,
                        tokens: data.tokens,
                        model: data.model || "AI Assistant",
                    },
                ]);
            }
        } catch (error: unknown) {
            if (error instanceof Error && error.name === "AbortError") {
                // Already handled above
                return;
            }
            console.error("Error sending message:", error);

            const errorMessage = error instanceof Error ? error.message : "Unknown error";
            const errorType = errorMessage.includes("fetch")
                ? "connection"
                : "unknown";

            setMessages((prev) => [
                ...prev,
                {
                    role: "assistant",
                    content: getErrorMessage(errorType, errorMessage),
                    timestamp: new Date(),
                    id: Date.now().toString(),
                    isError: true,
                    errorType,
                },
            ]);
        } finally {
            setIsLoading(false);
            setIsStreaming(false);
            abortControllerRef.current = null;
        }
    };

    const exportChat = () => {
        const chatData = {
            messages,
            timestamp: new Date().toISOString(),
        };
        const blob = new Blob([JSON.stringify(chatData, null, 2)], {
            type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `ai-chat-${new Date().toISOString().split("T")[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const filteredMessages = messages
        .filter((msg) => {
            if (filterType === "all") return true;
            return msg.type === filterType
        })
        .filter((msg) => {
            if (!searchTerm) return true;
            return msg.content.toLowerCase().includes(searchTerm.toLowerCase())
        })

    return (
        <TooltipProvider>
            <>
                {/* Backdrop */}
                <div
                    className={cn(
                        "fixed inset-0 bg-black/50 backdrop-blur-sm z-40 transition-opacity duration-300",
                        isOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                    )}
                    onClick={onClose}
                />

                {/* Side Panel */}
                <div
                    className={cn(
                        "fixed right-0 top-0 h-full w-full max-w-6xl bg-zinc-950 border-l border-zinc-800 z-50 flex flex-col transition-transform duration-300 ease-out shadow-2xl",
                        isOpen ? "translate-x-0" : "translate-x-full"
                    )}
                >
                    {/* Enhanced Header */}
                    <div className="shrink-0 border-b border-zinc-800 bg-zinc-900/80 backdrop-blur-sm">
                        <div className="flex items-center justify-between p-6">
                            <div className="flex items-center gap-3">
                                <div className="relative w-10 h-10 border rounded-full flex flex-col justify-center items-center">
                                    <Image src={"/logo.svg"} alt="Logo" width={28} height={28} />
                                </div>
                                <div>
                                    <h2 className="text-lg font-semibold text-zinc-100">
                                        Enhanced AI Assistant
                                    </h2>
                                    <p className="text-sm text-zinc-400">
                                        {messages.length} messages
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                                        >
                                            <Settings className="h-4 w-4" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                        <DropdownMenuCheckboxItem
                                            checked={autoSave}
                                            onCheckedChange={setAutoSave}
                                        >
                                            Auto-save conversations
                                        </DropdownMenuCheckboxItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem onClick={exportChat}>
                                            <Download className="h-4 w-4 mr-2" />
                                            Export Chat
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onClick={() => setMessages([])}>
                                            Clear All Messages
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>

                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={onClose}
                                    className="h-8 w-8 p-0 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                                >
                                    <X className="h-4 w-4" />
                                </Button>
                            </div>
                        </div>

                        {/* Enhanced Controls */}
                        <Tabs
                            value={chatMode}
                            onValueChange={(value) => setChatMode(value as "chat" | "review" | "fix" | "optimize")}
                            className="px-6"
                        >
                            <div className="flex items-center justify-between mb-4">
                                <TabsList className="grid w-full grid-cols-4 max-w-md">
                                    <TabsTrigger value="chat" className="flex items-center gap-1">
                                        <MessageSquare className="h-3 w-3" />
                                        Chat
                                    </TabsTrigger>
                                    <TabsTrigger
                                        value="review"
                                        className="flex items-center gap-1"
                                    >
                                        <Code className="h-3 w-3" />
                                        Review
                                    </TabsTrigger>
                                    <TabsTrigger value="fix" className="flex items-center gap-1">
                                        <RefreshCw className="h-3 w-3" />
                                        Fix
                                    </TabsTrigger>
                                    <TabsTrigger
                                        value="optimize"
                                        className="flex items-center gap-1"
                                    >
                                        <Zap className="h-3 w-3" />
                                        Optimize
                                    </TabsTrigger>
                                </TabsList>

                                <div className="flex items-center gap-2">
                                    <div className="hidden sm:flex items-center gap-2 text-xs text-zinc-400">
                                        <span className="text-zinc-500">Model:</span>
                                        <select
                                            title="Select Model"
                                            value={model}
                                            onChange={(e) => setModel(e.target.value)}
                                            className="bg-zinc-900/60 border border-zinc-800 rounded px-2 py-1 text-zinc-200 focus:outline-none"
                                        >
                                            <option value="qwen2.5-coder:3b">qwen2.5-coder:3b</option>
                                        </select>
                                    </div>
                                    <div className="relative">
                                        <Search className="absolute left-2 top-1/2 transform -translate-y-1/2 h-3 w-3 text-zinc-500" />
                                        <Input
                                            placeholder="Search messages..."
                                            value={searchTerm}
                                            onChange={(e) => setSearchTerm(e.target.value)}
                                            className="pl-7 h-8 w-40 bg-zinc-800/50 border-zinc-700/50"
                                        />
                                    </div>

                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                                                <Filter className="h-3 w-3" />
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                            <DropdownMenuItem onClick={() => setFilterType("all")}>
                                                All Messages
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => setFilterType("chat")}>
                                                Chat Only
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onClick={() => setFilterType("code_review")}
                                            >
                                                Code Reviews
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onClick={() => setFilterType("error_fix")}
                                            >
                                                Error Fixes
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onClick={() => setFilterType("optimization")}
                                            >
                                                Optimizations
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </div>
                        </Tabs>
                    </div>

                    {/* Messages Container */}
                    <div className="flex-1 overflow-y-auto bg-zinc-950">
                        <div className="p-6 space-y-6">
                            {filteredMessages.length === 0 && !isLoading && (
                                <div className="text-center text-zinc-500 py-16">
                                    <div className="relative w-16 h-16 border rounded-full flex flex-col justify-center items-center mx-auto mb-4">
                                        <Brain className="h-8 w-8 text-zinc-400" />
                                    </div>
                                    <h3 className="text-xl font-semibold mb-3 text-zinc-300">
                                        Enhanced AI Assistant
                                    </h3>
                                    <p className="text-zinc-400 max-w-md mx-auto leading-relaxed mb-6">
                                        Advanced AI coding assistant with comprehensive analysis
                                        capabilities.
                                    </p>
                                    <div className="grid grid-cols-2 gap-2 max-w-lg mx-auto">
                                        {[
                                            "Review my React component for performance",
                                            "Fix TypeScript compilation errors",
                                            "Optimize database query performance",
                                            "Add comprehensive error handling",
                                            "Implement security best practices",
                                            "Refactor code for better maintainability",
                                        ].map((suggestion) => (
                                            <button
                                                key={suggestion}
                                                onClick={() => setInput(suggestion)}
                                                className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-sm text-zinc-300 transition-colors text-left"
                                            >
                                                {suggestion}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {filteredMessages.map((msg) => (
                                <div key={msg.id} className="space-y-4">
                                    <div
                                        className={cn(
                                            "flex items-start gap-4 group",
                                            msg.role === "user" ? "justify-end" : "justify-start"
                                        )}
                                    >
                                        {msg.role === "assistant" && (
                                            <div className="relative w-10 h-10 border rounded-full flex flex-col justify-center items-center">
                                                {msg.isError ? (
                                                    <AlertTriangle className="h-5 w-5 text-red-400" />
                                                ) : (
                                                    <Brain className="h-5 w-5 text-zinc-400" />
                                                )}
                                            </div>
                                        )}

                                        <div
                                            className={cn(
                                                "max-w-[85%] rounded-xl shadow-sm",
                                                msg.role === "user"
                                                    ? "bg-zinc-900/70 text-white p-4 rounded-br-md"
                                                    : msg.isError
                                                        ? "bg-red-950/30 backdrop-blur-sm text-zinc-100 p-5 rounded-bl-md border border-red-800/50"
                                                        : "bg-zinc-900/80 backdrop-blur-sm text-zinc-100 p-5 rounded-bl-md border border-zinc-800/50"
                                            )}
                                        >
                                            {msg.role === "assistant" && !msg.isError && (
                                                <MessageTypeIndicator
                                                    type={msg.type}
                                                    model={msg.model}
                                                    tokens={msg.tokens}
                                                />
                                            )}

                                            <div className="prose prose-invert prose-sm max-w-none">
                                                <ReactMarkdown
                                                    remarkPlugins={[remarkGfm, remarkMath]}
                                                    rehypePlugins={[rehypeKatex]}
                                                    components={{
                                                        code: ({ children, className, inline, ...props }: { children?: React.ReactNode; className?: string; inline?: boolean }) => {
                                                            const match = /language-(\w+)/.exec(className || '');
                                                            if (inline || !match) {
                                                                return (
                                                                    <code className={cn("bg-zinc-800 px-1 py-0.5 rounded text-sm", className)}>
                                                                        {children}
                                                                    </code>
                                                                );
                                                            }
                                                            return (
                                                                <div className="bg-zinc-800 rounded-lg p-4 my-4">
                                                                    <pre className="text-sm text-zinc-100 overflow-x-auto">
                                                                        <code className={className}>{children}</code>
                                                                    </pre>
                                                                </div>
                                                            );
                                                        },
                                                    }}
                                                >
                                                    {msg.content}
                                                </ReactMarkdown>
                                                {msg.isStreaming && (
                                                    <span className="inline-block w-2 h-4 bg-blue-400 animate-pulse ml-0.5 align-text-bottom" />
                                                )}
                                            </div>

                                            {/* Message actions */}
                                            <div className="flex items-center justify-between mt-3 pt-2 border-t border-zinc-700/30">
                                                <div className="text-xs text-zinc-500">
                                                    {msg.timestamp.toLocaleTimeString()}
                                                </div>
                                                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() =>
                                                            navigator.clipboard.writeText(msg.content)
                                                        }
                                                        className="h-6 w-6 p-0 text-zinc-400 hover:text-zinc-200"
                                                    >
                                                        <Copy className="h-3 w-3" />
                                                    </Button>
                                                    {msg.isError && (
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={retryLastMessage}
                                                            className="h-6 px-2 text-xs text-red-400 hover:text-red-300 gap-1"
                                                        >
                                                            <RotateCw className="h-3 w-3" />
                                                            Retry
                                                        </Button>
                                                    )}
                                                    {!msg.isError && (
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => setInput(msg.content)}
                                                            className="h-6 w-6 p-0 text-zinc-400 hover:text-zinc-200"
                                                        >
                                                            <RefreshCw className="h-3 w-3" />
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {msg.role === "user" && (
                                            <Avatar className="h-9 w-9 border border-zinc-700 bg-zinc-800 shrink-0">
                                                <AvatarFallback className="bg-zinc-700 text-zinc-300">
                                                    <User className="h-5 w-5" />
                                                </AvatarFallback>
                                            </Avatar>
                                        )}
                                    </div>
                                </div>
                            ))}

                            {isLoading && !isStreaming && (
                                <div className="flex items-start gap-4 justify-start">
                                    <div className="relative w-10 h-10 border rounded-full flex flex-col justify-center items-center">
                                        <Brain className="h-5 w-5 text-zinc-400" />
                                    </div>
                                    <div className="bg-zinc-900/80 backdrop-blur-sm border border-zinc-800/50 p-5 rounded-xl rounded-bl-md flex items-center gap-3">
                                        <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                                        <span className="text-sm text-zinc-300">
                                            {chatMode === "review"
                                                ? "Analyzing code structure and patterns..."
                                                : chatMode === "fix"
                                                    ? "Identifying issues and solutions..."
                                                    : chatMode === "optimize"
                                                        ? "Analyzing performance bottlenecks..."
                                                        : "Processing your request..."}
                                        </span>
                                    </div>
                                </div>
                            )}

                            <div ref={messagesEndRef} className="h-1" />
                        </div>
                    </div>

                    {/* Enhanced Input Form */}
                    <form
                        onSubmit={handleSendMessage}
                        className="shrink-0 p-4 border-t border-zinc-800 bg-zinc-900/80 backdrop-blur-sm"
                    >
                        {/* Attach file indicator */}
                        {attachFile && editorContext && (
                            <div className="flex items-center gap-2 mb-2 px-2">
                                <div className="flex items-center gap-1.5 bg-zinc-800 rounded-md px-2.5 py-1 text-xs text-zinc-300">
                                    <Paperclip className="h-3 w-3 text-blue-400" />
                                    <span>{editorContext.fileName}</span>
                                    <button
                                        type="button"
                                        title="Remove attached file"
                                        onClick={() => setAttachFile(false)}
                                        className="ml-1 text-zinc-500 hover:text-zinc-300"
                                    >
                                        <X className="h-3 w-3" />
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="flex items-end gap-3">
                            <div className="flex-1 relative">
                                <Textarea
                                    placeholder={
                                        chatMode === "chat"
                                            ? "Ask about your code, request improvements, or paste code to analyze..."
                                            : chatMode === "review"
                                                ? "Describe what you'd like me to review in your code..."
                                                : chatMode === "fix"
                                                    ? "Describe the issue you're experiencing..."
                                                    : "Describe what you'd like me to optimize..."
                                    }
                                    value={input}
                                    onChange={(e) => setInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                                            handleSendMessage(e as unknown as React.FormEvent);
                                        }
                                    }}
                                    disabled={isLoading}
                                    className="min-h-[44px] max-h-32 bg-zinc-800/50 border-zinc-700/50 text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:ring-blue-500/20 resize-none pr-24"
                                    rows={1}
                                />
                                <div className="absolute right-3 bottom-3 flex items-center gap-2">
                                    {/* Attach file toggle */}
                                    {editorContext && (
                                        <button
                                            type="button"
                                            onClick={() => setAttachFile(!attachFile)}
                                            className={cn(
                                                "p-1 rounded transition-colors",
                                                attachFile
                                                    ? "text-blue-400 bg-blue-400/10"
                                                    : "text-zinc-500 hover:text-zinc-300"
                                            )}
                                            title={`Attach ${editorContext.fileName}`}
                                        >
                                            <Paperclip className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                    <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-xs text-zinc-500 bg-zinc-800 border border-zinc-700 rounded">
                                        ⌘↵
                                    </kbd>
                                </div>
                            </div>

                            {isStreaming ? (
                                <Button
                                    type="button"
                                    onClick={stopStreaming}
                                    className="h-11 px-4 bg-red-600 hover:bg-red-700 text-white border-0 transition-colors"
                                >
                                    <StopCircle className="h-4 w-4" />
                                </Button>
                            ) : (
                                <Button
                                    type="submit"
                                    disabled={isLoading || !input.trim()}
                                    className="h-11 px-4 bg-blue-600 hover:bg-blue-700 text-white border-0 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                >
                                    {isLoading ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                        <Send className="h-4 w-4" />
                                    )}
                                </Button>
                            )}
                        </div>
                    </form>
                </div>
            </>
        </TooltipProvider>
    );
};

// ── Error message helper ─────────────────────────────────────────────
function getErrorMessage(errorType?: string, details?: string): string {
    switch (errorType) {
        case "connection":
            return "⚠️ **Cannot connect to Ollama**\n\nMake sure Ollama is running. You can start it from the system tray or run `ollama serve` in your terminal.";
        case "timeout":
            return "⏱️ **Response timed out**\n\nThe AI model took too long to respond. This can happen when:\n- The model is loading for the first time\n- Your system is under heavy load\n\nTry again with a shorter message.";
        case "ollama_error":
            return `🔴 **Ollama Error**\n\n${details || "An error occurred with the Ollama service."}`;
        default:
            return `❌ **Something went wrong**\n\n${details || "An unexpected error occurred. Please try again."}`;
    }
}