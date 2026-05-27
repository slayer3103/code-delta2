"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { 
  Bot, 
  FileText, 
  Loader2,
  Power,
  PowerOff,
  Wifi,
  WifiOff,
} from "lucide-react";
import React from "react";
import { cn } from "@/lib/utils";
import { AIChatSidePanel } from "@/modules/ai-chat/components/ai-chat-sidebarpanel";

interface OllamaStatus {
  status: "connected" | "disconnected" | "checking";
  model: string;
  modelAvailable?: boolean;
  error?: string;
}

interface EditorContext {
  fileName: string;
  content: string;
  language: string;
}

interface ToggleAIProps {
  isEnabled: boolean;
  onToggle: (value: boolean) => void;
  suggestionLoading: boolean;
  loadingProgress?: number;
  activeFeature?: string;
  editorContext?: EditorContext;
}

const ToggleAI: React.FC<ToggleAIProps> = ({
  isEnabled,
  onToggle,
  suggestionLoading,
  loadingProgress = 0,
  activeFeature,
  editorContext,
}) => {
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus>({
    status: "checking",
    model: "",
  });

  const checkOllamaStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/ollama-status");
      if (res.ok) {
        const data = await res.json();
        setOllamaStatus({
          status: data.status,
          model: data.model,
          modelAvailable: data.modelAvailable,
          error: data.error,
        });
      } else {
        setOllamaStatus({
          status: "disconnected",
          model: "",
          error: "Failed to check status",
        });
      }
    } catch {
      setOllamaStatus({
        status: "disconnected",
        model: "",
        error: "Failed to reach status endpoint",
      });
    }
  }, []);

  // Poll Ollama status every 30 seconds
  useEffect(() => {
    checkOllamaStatus();
    const interval = setInterval(checkOllamaStatus, 30000);
    return () => clearInterval(interval);
  }, [checkOllamaStatus]);

  const getStatusColor = () => {
    if (ollamaStatus.status === "checking") return "bg-yellow-500";
    if (ollamaStatus.status === "connected" && ollamaStatus.modelAvailable)
      return "bg-green-500";
    if (ollamaStatus.status === "connected" && !ollamaStatus.modelAvailable)
      return "bg-yellow-500";
    return "bg-red-500";
  };

  const getStatusText = () => {
    if (ollamaStatus.status === "checking") return "Checking...";
    if (ollamaStatus.status === "connected" && ollamaStatus.modelAvailable)
      return `Connected · ${ollamaStatus.model}`;
    if (ollamaStatus.status === "connected" && !ollamaStatus.modelAvailable)
      return `Model not found: ${ollamaStatus.model}`;
    return ollamaStatus.error || "Ollama not running";
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button 
            size="sm" 
            variant={isEnabled ? "default" : "outline"}
            className={cn(
              "relative gap-2 h-8 px-3 text-sm font-medium transition-all duration-200",
              isEnabled 
                ? "bg-zinc-900 hover:bg-zinc-800 text-zinc-50 border-zinc-800 dark:bg-zinc-50 dark:hover:bg-zinc-200 dark:text-zinc-900 dark:border-zinc-200" 
                : "bg-background hover:bg-accent text-foreground border-border",
              suggestionLoading && "opacity-75"
            )}
            onClick={(e) => e.preventDefault()}
          >
            {suggestionLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Bot className="h-4 w-4" />
            )}
            <span>AI</span>
            {isEnabled ? (
              <div className={cn("w-2 h-2 rounded-full animate-pulse", getStatusColor())} />
            ) : (
              <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="flex items-center justify-between py-2">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">AI Assistant</span>
            </div>
            <Badge 
              variant="outline" 
              className={cn(
                "text-xs",
                isEnabled 
                  ? "bg-zinc-900 text-zinc-50 border-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:border-zinc-200" 
                  : "bg-muted text-muted-foreground"
              )}
            >
              {isEnabled ? "Active" : "Inactive"}
            </Badge>
          </DropdownMenuLabel>

          {/* Ollama Connection Status */}
          <div className="px-3 pb-2">
            <div className="flex items-center gap-2 text-xs">
              {ollamaStatus.status === "connected" ? (
                <Wifi className="h-3 w-3 text-green-500" />
              ) : ollamaStatus.status === "checking" ? (
                <Loader2 className="h-3 w-3 animate-spin text-yellow-500" />
              ) : (
                <WifiOff className="h-3 w-3 text-red-500" />
              )}
              <span className={cn(
                "text-xs",
                ollamaStatus.status === "connected" ? "text-green-600 dark:text-green-400" :
                ollamaStatus.status === "checking" ? "text-yellow-600 dark:text-yellow-400" :
                "text-red-600 dark:text-red-400"
              )}>
                {getStatusText()}
              </span>
            </div>
          </div>
          
          {suggestionLoading && activeFeature && (
            <div className="px-3 pb-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{activeFeature}</span>
                  <span>{Math.round(loadingProgress)}%</span>
                </div>
                <Progress 
                  value={loadingProgress} 
                  className="h-1.5"
                />
              </div>
            </div>
          )}
          
          <DropdownMenuSeparator />

          {/* Inline Suggestions Usage Instructions */}
          <div className="px-3 py-2">
            <p className="text-xs font-medium text-muted-foreground mb-2">Inline Suggestions</p>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Accept suggestion</span>
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-muted border border-border rounded text-foreground">Tab</kbd>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Reject suggestion</span>
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-muted border border-border rounded text-foreground">Esc</kbd>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Trigger manually</span>
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-muted border border-border rounded text-foreground">Ctrl+Space</kbd>
              </div>
            </div>
          </div>

          <DropdownMenuSeparator />
          
          <DropdownMenuItem 
            onClick={() => onToggle(!isEnabled)}
            className="py-2.5 cursor-pointer"
          >
            <div className="flex items-center justify-between w-full">
              <div className="flex items-center gap-3">
                {isEnabled ? (
                  <Power className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <PowerOff className="h-4 w-4 text-muted-foreground" />
                )}
                <div>
                  <div className="text-sm font-medium">
                    {isEnabled ? "Disable" : "Enable"} AI
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Toggle AI assistance
                  </div>
                </div>
              </div>
              <div className={cn(
                "w-8 h-4 rounded-full border transition-all duration-200 relative",
                isEnabled 
                  ? "bg-zinc-900 border-zinc-900 dark:bg-zinc-50 dark:border-zinc-50" 
                  : "bg-muted border-border"
              )}>
                <div className={cn(
                  "w-3 h-3 rounded-full bg-background transition-all duration-200 absolute top-0.5",
                  isEnabled ? "left-4" : "left-0.5"
                )} />
              </div>
            </div>
          </DropdownMenuItem>
          
          <DropdownMenuSeparator />
          
          <DropdownMenuItem 
            onClick={() => setIsChatOpen(true)}
            className="py-2.5 cursor-pointer"
          >
            <div className="flex items-center gap-3 w-full">
              <FileText className="h-4 w-4 text-muted-foreground" />
              <div>
                <div className="text-sm font-medium">Open Chat</div>
                <div className="text-xs text-muted-foreground">
                  Chat with AI assistant
                </div>
              </div>
            </div>
          </DropdownMenuItem>

          <DropdownMenuItem 
            onClick={checkOllamaStatus}
            className="py-2.5 cursor-pointer"
          >
            <div className="flex items-center gap-3 w-full">
              <Wifi className="h-4 w-4 text-muted-foreground" />
              <div>
                <div className="text-sm font-medium">Refresh Status</div>
                <div className="text-xs text-muted-foreground">
                  Check Ollama connection
                </div>
              </div>
            </div>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

<AIChatSidePanel
  isOpen={isChatOpen}
  onClose={() => setIsChatOpen(false)}
  editorContext={editorContext}
/>
    </>
  );
};

export default ToggleAI;
