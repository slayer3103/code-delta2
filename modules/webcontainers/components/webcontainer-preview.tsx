"use client";
import React, { useEffect, useState, useRef, useCallback } from "react";

import { transformToWebContainerFormat } from "../hooks/transformer";
import { CheckCircle, Loader2, XCircle } from "lucide-react";
import { Progress } from "@/components/ui/progress";

import { WebContainer } from "@webcontainer/api";
import { TemplateFolder } from "@/modules/playground/lib/path-to-json";
import TerminalComponent, { TerminalRef } from "./terminal";

interface WebContainerPreviewProps {
  templateData: TemplateFolder;
  serverUrl: string;
  isLoading: boolean;
  error: string | null;
  instance: WebContainer | null;
  writeFileSync: (path: string, content: string) => Promise<void>;
  forceResetup?: boolean;
  refreshKey?: number; // Increment this to trigger an iframe refresh after file saves
}
const WebContainerPreview = ({
  templateData,
  error,
  instance,
  isLoading,
  forceResetup = false,
  refreshKey = 0,
}: WebContainerPreviewProps) => {
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [_loadingState, setLoadingState] = useState({
    transforming: false,
    mounting: false,
    installing: false,
    starting: false,
    ready: false,
  });
  const [currentStep, setCurrentStep] = useState(0);
  const totalSteps = 4;
  const [setupError, setSetupError] = useState<string | null>(null);

  // Use refs for setup flags to avoid re-triggering the useEffect
  const isSetupCompleteRef = useRef(false);
  const isSetupInProgressRef = useRef(false);

  const terminalRef = useRef<TerminalRef>(null);

  // Helper: write to terminal safely (buffers if terminal not ready)
  const writeToTerminal = useCallback((message: string) => {
    if (terminalRef.current?.writeToTerminal) {
      terminalRef.current.writeToTerminal(message);
    }
  }, []);

  // Detect the correct start command from package.json scripts
  const getStartCommand = useCallback(async (wcInstance: WebContainer): Promise<{ cmd: string; args: string[] }> => {
    try {
      const pkgJson = await wcInstance.fs.readFile("package.json", "utf8");
      const pkg = JSON.parse(pkgJson);
      const scripts = pkg.scripts || {};

      // Priority: dev > start > serve
      if (scripts.dev) {
        return { cmd: "npm", args: ["run", "dev"] };
      }
      if (scripts.start) {
        return { cmd: "npm", args: ["start"] };
      }
      if (scripts.serve) {
        return { cmd: "npm", args: ["run", "serve"] };
      }

      // Fallback
      return { cmd: "npm", args: ["start"] };
    } catch {
      return { cmd: "npm", args: ["start"] };
    }
  }, []);

  // Reset setup state when forceResetup changes
  useEffect(() => {
    if (forceResetup) {
      isSetupCompleteRef.current = false;
      isSetupInProgressRef.current = false;
      setPreviewUrl("");
      setCurrentStep(0);
      setLoadingState({
        transforming: false,
        mounting: false,
        installing: false,
        starting: false,
        ready: false,
      });
    }
  }, [forceResetup]);

  useEffect(() => {
    let cancelled = false;

    async function setupContainer() {
      if (!instance || isSetupCompleteRef.current || isSetupInProgressRef.current) return;

      isSetupInProgressRef.current = true;

      try {
        setSetupError(null);

        if (cancelled) return;

        // Step-1 transform data
        setLoadingState((prev) => ({ ...prev, transforming: true }));
        setCurrentStep(1);
        writeToTerminal("🔄 Transforming template data...\r\n");

        const files = transformToWebContainerFormat(templateData);

        if (cancelled) return;

        setLoadingState((prev) => ({
          ...prev,
          transforming: false,
          mounting: true,
        }));
        setCurrentStep(2);

        //  Step-2 Mount Files (always mount fresh from current templateData)
        writeToTerminal("📁 Mounting files to WebContainer...\r\n");
        await instance.mount(files);

        if (cancelled) return;

        writeToTerminal("✅ Files mounted successfully\r\n");
        setLoadingState((prev) => ({
          ...prev,
          mounting: false,
          installing: true,
        }));
        setCurrentStep(3);

        // Step-3 Install dependencies
        writeToTerminal("📦 Installing dependencies...\r\n");

        const installProcess = await instance.spawn("npm", ["install"]);

        installProcess.output.pipeTo(
          new WritableStream({
            write(data) {
              if (!cancelled) {
                writeToTerminal(data);
              }
            },
          })
        );

        const installExitCode = await installProcess.exit;

        if (cancelled) return;

        if (installExitCode !== 0) {
          throw new Error(
            `Failed to install dependencies. Exit code: ${installExitCode}`
          );
        }

        writeToTerminal("✅ Dependencies installed successfully\r\n");

        setLoadingState((prev) => ({
          ...prev,
          installing: false,
          starting: true,
        }));
        setCurrentStep(4);

        // STEP-4 Start The Server
        const startCmd = await getStartCommand(instance);
        writeToTerminal(`🚀 Starting development server (${startCmd.cmd} ${startCmd.args.join(" ")})...\r\n`);

        const startProcess = await instance.spawn(startCmd.cmd, startCmd.args);

        instance.on("server-ready", (_port: number, url: string) => {
          if (cancelled) return;
          writeToTerminal(`🌐 Server ready at ${url}\r\n`);
          setPreviewUrl(url);
          setLoadingState((prev) => ({
            ...prev,
            starting: false,
            ready: true,
          }));
          isSetupCompleteRef.current = true;
          isSetupInProgressRef.current = false;
        });

        // Handle start process output - stream to terminal
        startProcess.output.pipeTo(
          new WritableStream({
            write(data) {
              if (!cancelled) {
                writeToTerminal(data);
              }
            },
          })
        );
      } catch (err) {
        if (cancelled) return;
        console.error("Error setting up container:", err);
        const errorMessage = err instanceof Error ? err.message : String(err);
        writeToTerminal(`❌ Error: ${errorMessage}\r\n`);
        setSetupError(errorMessage);
        isSetupInProgressRef.current = false;
        setLoadingState({
          transforming: false,
          mounting: false,
          installing: false,
          starting: false,
          ready: false,
        });
      }
    }

    setupContainer();

    return () => {
      cancelled = true;
    };
  }, [instance, templateData, writeToTerminal, getStartCommand]);

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center space-y-4 max-w-md p-6 rounded-lg bg-gray-50 dark:bg-gray-900">
          <Loader2 className="h-10 w-10 animate-spin text-primary mx-auto" />
          <h3 className="text-lg font-medium">Initializing WebContainer</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Setting up the environment for your project...
          </p>
        </div>
      </div>
    );
  }

  if (error || setupError) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 p-6 rounded-lg max-w-md">
          <div className="flex items-center gap-2 mb-3">
            <XCircle className="h-5 w-5" />
            <h3 className="font-semibold">Error</h3>
          </div>
          <p className="text-sm">{error || setupError}</p>
        </div>
      </div>
    );
  }
  const getStepIcon = (stepIndex: number) => {
    if (stepIndex < currentStep) {
      return <CheckCircle className="h-5 w-5 text-green-500" />;
    } else if (stepIndex === currentStep) {
      return <Loader2 className="h-5 w-5 animate-spin text-blue-500" />;
    } else {
      return <div className="h-5 w-5 rounded-full border-2 border-gray-300" />;
    }
  };

  const getStepText = (stepIndex: number, label: string) => {
    const isActive = stepIndex === currentStep;
    const isComplete = stepIndex < currentStep;

    return (
      <span
        className={`text-sm font-medium ${
          isComplete
            ? "text-green-600"
            : isActive
            ? "text-blue-600"
            : "text-gray-500"
        }`}
      >
        {label}
      </span>
    );
  };

  return (
    <div className="h-full w-full flex flex-col">
      {!previewUrl ? (
        <div className="h-full flex flex-col">
          <div className="w-full max-w-md p-6 m-5 rounded-lg bg-white dark:bg-zinc-800 shadow-sm mx-auto">
            <Progress
              value={(currentStep / totalSteps) * 100}
              className="h-2 mb-6"
            />

            <div className="space-y-4 mb-6">
              <div className="flex items-center gap-3">
                {getStepIcon(1)}
                {getStepText(1, "Transforming template data")}
              </div>
              <div className="flex items-center gap-3">
                {getStepIcon(2)}
                {getStepText(2, "Mounting files")}
              </div>
              <div className="flex items-center gap-3">
                {getStepIcon(3)}
                {getStepText(3, "Installing dependencies")}
              </div>
              <div className="flex items-center gap-3">
                {getStepIcon(4)}
                {getStepText(4, "Starting development server")}
              </div>
            </div>
          </div>

          {/* Terminal */}
          <div className="flex-1 p-4">
            <TerminalComponent
              ref={terminalRef}
              webContainerInstance={instance}
              theme="dark"
              className="h-full"
            />
          </div>
        </div>
      ) : (
        <div className="h-full flex flex-col">
          <div className="flex-1">
            <iframe
              ref={iframeRef}
              key={refreshKey}
              src={previewUrl}
              className="w-full h-full border-none"
              title="WebContainer Preview"
            />
          </div>

          <div className="h-64 border-t">
            <TerminalComponent
              ref={terminalRef}
              webContainerInstance={instance}
              theme="dark"
              className="h-full"
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default WebContainerPreview;
