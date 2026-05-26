import { useState, useEffect, useCallback } from "react";
import { WebContainer } from "@webcontainer/api";
import { TemplateFolder } from "@/modules/playground/lib/path-to-json";

declare global {
  interface Window {
    _webcontainerPromise?: Promise<WebContainer> | null;
  }
}

interface UseWebContainerProps {
  templateData: TemplateFolder;
}

interface UseWebContaierReturn {
  serverUrl: string | null;
  isLoading: boolean;
  error: string | null;
  instance: WebContainer | null;
  writeFileSync: (path: string, content: string) => Promise<void>;
  destory: () => void;
}

// Use window to persist the promise across Fast Refresh
const getWebContainerPromise = (): Promise<WebContainer> | null => {
  if (typeof window !== "undefined") {
    return window._webcontainerPromise || null;
  }
  return null;
};

const setWebContainerPromise = (promise: Promise<WebContainer> | null) => {
  if (typeof window !== "undefined") {
    window._webcontainerPromise = promise;
  }
};

export const useWebContainer = ({
  templateData: _templateData,
}: UseWebContainerProps): UseWebContaierReturn => {
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [instance, setInstance] = useState<WebContainer | null>(null);

  useEffect(() => {
    let mounted = true;

    async function initializeWebContainer() {
      try {
        let promise = getWebContainerPromise();
        if (!promise) {
          promise = WebContainer.boot();
          setWebContainerPromise(promise);
        }
        const webcontainerInstance = await promise;

        if (!mounted) return;

        setInstance(webcontainerInstance);
        setIsLoading(false);
      } catch (error) {
        console.error("Failed to initialize WebContainer:", error);
        setWebContainerPromise(null);
        if (mounted) {
          setError(
            error instanceof Error
              ? error.message
              : "Failed to initialize WebContainer"
          );
          setIsLoading(false);
        }
      }
    }

    initializeWebContainer();

    return () => {
      mounted = false;
      // In React Strict Mode, we don't want to teardown the webcontainer 
      // immediately on unmount because it might be remounted instantly.
    };
  }, []);

  const writeFileSync = useCallback(
    async (path: string, content: string): Promise<void> => {
      if (!instance) {
        throw new Error("WebContainer instance is not available");
      }

      try {
        const pathParts = path.split("/");
        const folderPath = pathParts.slice(0, -1).join("/");

        if (folderPath) {
          await instance.fs.mkdir(folderPath, { recursive: true }); // Create folder structure recursively
        }

        await instance.fs.writeFile(path, content);
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : "Failed to write file";
        console.error(`Failed to write file at ${path}:`, err);
        throw new Error(`Failed to write file at ${path}: ${errorMessage}`);
      }
    },
    [instance]
  );

  const destory = useCallback(()=>{
    if(instance){
        instance.teardown();
        setWebContainerPromise(null);
        setInstance(null);
        setServerUrl(null);
    }
  },[instance]);

  return {serverUrl , isLoading , error , instance , writeFileSync , destory}
};
