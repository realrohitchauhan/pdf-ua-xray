import React from "react";
import { AlertTriangle, Copy, Check, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string;
  copied: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: "",
      copied: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    this.setState({
      error,
      componentStack: info.componentStack ?? "",
    });
  }

  private handleCopy = async (): Promise<void> => {
    const details = [
      `PDF-UA X-Ray Error Report`,
      `Timestamp: ${new Date().toISOString()}`,
      `UserAgent: ${navigator.userAgent}`,
      `Message: ${this.state.error?.message ?? "Unknown error"}`,
      `Stack:\n${this.state.error?.stack ?? "N/A"}`,
      `ComponentStack:\n${this.state.componentStack || "N/A"}`,
    ].join("\n\n");

    try {
      await navigator.clipboard.writeText(details);
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement("textarea");
      ta.value = details;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 2000);
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full bg-[#F1F5F9] flex items-center justify-center p-6">
        <div
          role="alert"
          aria-labelledby="workbench-error-title"
          aria-describedby="workbench-error-desc"
          className="w-full max-w-xl rounded-[6px] border border-[#CBD5E1] bg-white p-6"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-[#DC2626] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h1 id="workbench-error-title" className="text-base font-semibold text-[#0F172A]">
                Workbench runtime error
              </h1>
              <p id="workbench-error-desc" className="mt-1 text-xs text-[#475569]">
                An unexpected error interrupted local PDF inspection. Copy the
                error details below and submit an issue if reproducible.
              </p>
              <pre className="mt-3 max-h-48 overflow-auto rounded-[4px] border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-mono text-[11px] text-[#991B1B]">
                {this.state.error?.message ?? "Unknown runtime error"}
              </pre>
              <div className="mt-4 flex items-center gap-2">
                <Button variant="default" size="sm" onClick={this.handleCopy}>
                  {this.state.copied ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {this.state.copied ? "Copied" : "Copy Error Details"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.location.reload()}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reload Workbench
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
