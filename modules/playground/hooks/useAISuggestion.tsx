import { useState, useCallback, useRef } from "react";
import type { editor } from "monaco-editor";
import type { Monaco } from "@monaco-editor/react";


interface AISuggestionsState {
    suggestion: string | null;
    isLoading: boolean;
    position: { line: number; column: number } | null;
    decoration: string[];
    isEnabled: boolean;
}

interface UseAISuggestionsReturn extends AISuggestionsState {
    toggleEnabled: () => void;
    fetchSuggestion: (type: string, editor: editor.IStandaloneCodeEditor, fileName?: string) => Promise<void>;
    acceptSuggestion: (editor: editor.IStandaloneCodeEditor, monaco: Monaco) => void;
    rejectSuggestion: (editor: editor.IStandaloneCodeEditor) => void;
    clearSuggestion: (editor: editor.IStandaloneCodeEditor) => void;
}

export const useAISuggestions = (): UseAISuggestionsReturn => {
    const [state, setState] = useState<AISuggestionsState>({
        suggestion: null,
        isLoading: false,
        position: null,
        decoration: [],
        isEnabled: true,
    });

    // Abort controller to cancel in-flight requests when a new one fires
    const abortControllerRef = useRef<AbortController | null>(null);
    // Track whether a fetch is currently in progress to prevent concurrent requests
    const isFetchingRef = useRef(false);

    const toggleEnabled = useCallback(() => {
        setState((prev) => ({ ...prev, isEnabled: !prev.isEnabled }))
    }, [])

    const fetchSuggestion = useCallback(async (type: string, editorInstance: editor.IStandaloneCodeEditor, fileName?: string) => {
        if (!editorInstance) return;

        // Read current state synchronously to check isEnabled
        let isEnabled = true;
        setState((prev) => {
            isEnabled = prev.isEnabled;
            return prev; // no-op state update
        });

        if (!isEnabled) return;

        const model = editorInstance.getModel();
        const cursorPosition = editorInstance.getPosition();

        if (!model || !cursorPosition) return;

        // Cancel any in-flight request
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }

        // If already fetching, just abort and wait for next trigger
        if (isFetchingRef.current) {
            return;
        }

        const controller = new AbortController();
        abortControllerRef.current = controller;
        isFetchingRef.current = true;

        setState((prev) => ({ ...prev, isLoading: true }));

        try {
            const payload: Record<string, unknown> = {
                fileContent: model.getValue(),
                cursorLine: cursorPosition.lineNumber - 1,
                cursorColumn: cursorPosition.column - 1,
                suggestionType: type,
            };

            // Include file name for better language detection
            if (fileName) {
                payload.fileName = fileName;
            }

            const response = await fetch("/api/code-completion", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                signal: controller.signal,
            });

            if (!response.ok) {
                throw new Error(`API responded with status ${response.status}`);
            }

            const data = await response.json();

            if (data.suggestion) {
                const suggestionText = data.suggestion.trim();

                // Only apply if we weren't aborted
                if (!controller.signal.aborted) {
                    setState((prev) => ({
                        ...prev,
                        suggestion: suggestionText,
                        position: {
                            line: cursorPosition.lineNumber,
                            column: cursorPosition.column
                        },
                        isLoading: false
                    }));
                }
            } else {
                if (!controller.signal.aborted) {
                    setState((prev) => ({ ...prev, isLoading: false }));
                }
            }
        } catch (error: unknown) {
            if (error instanceof Error && error.name === "AbortError") {
                // Request was intentionally cancelled, silently ignore
                return;
            }
            console.error("Error fetching code suggestion:", error);
            setState((prev) => ({ ...prev, isLoading: false }));
        } finally {
            isFetchingRef.current = false;
        }
    }, []);


    const acceptSuggestion = useCallback((editorInstance: editor.IStandaloneCodeEditor, monacoInstance: Monaco) => {
            setState((currentState) => {
                if (!currentState.suggestion || !currentState.position || !editorInstance || !monacoInstance) {
                    return currentState;
                }

                const { line, column } = currentState.position;
                const sanitizedSuggestion = currentState.suggestion.replace(/^\d+:\s*/gm, "");

                editorInstance.executeEdits("", [
                    {
                        range: new monacoInstance.Range(line, column, line, column),
                        text: sanitizedSuggestion,
                        forceMoveMarkers: true,
                    }
                ]);

                if(editorInstance && currentState.decoration.length > 0){
                    editorInstance.deltaDecorations(currentState.decoration , [])
                }

                return {
                    ...currentState,
                    suggestion:null,
                    position:null,
                    decoration:[]
                }
            })
    }, [])

    const rejectSuggestion = useCallback((editorInstance: editor.IStandaloneCodeEditor)=>{
            setState((currentState)=>{
                 if(editorInstance && currentState.decoration.length > 0){
                    editorInstance.deltaDecorations(currentState.decoration , [])
                }

                return {
                    ...currentState,
                    suggestion:null,
                    position:null,
                    decoration:[]
                }
            })
    },[]);
 
    const clearSuggestion = useCallback((editorInstance: editor.IStandaloneCodeEditor) => {
    setState((currentState) => {
      if (editorInstance && currentState.decoration.length > 0) {
        editorInstance.deltaDecorations(currentState.decoration, []);
      }
      return {
        ...currentState,
        suggestion: null,
        position: null,
        decoration: [],
      };
    });
  }, []);


  return {
    ...state,
    toggleEnabled,
    fetchSuggestion,
    acceptSuggestion,
    rejectSuggestion,
    clearSuggestion
  }

}