"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("[app.global-error]", error.digest ?? error.name);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#f6f7f9",
          color: "#12151c",
          fontFamily: "system-ui, -apple-system, sans-serif",
          padding: "24px",
        }}
      >
        <main
          style={{
            maxWidth: "420px",
            width: "100%",
            backgroundColor: "#ffffff",
            border: "1px solid #e1e5ed",
            borderRadius: "14px",
            padding: "32px",
            textAlign: "center",
            boxShadow: "0 1px 2px rgba(18, 21, 28, 0.05)",
          }}
        >
          <h1 style={{ fontSize: "20px", fontWeight: 600, margin: 0, letterSpacing: "-0.02em" }}>
            SupportAI hit an unexpected error
          </h1>
          <p style={{ fontSize: "14px", lineHeight: 1.6, color: "#525b6c", marginTop: "10px", marginBottom: "20px" }}>
            Please retry to reload the application.{error.digest ? ` Reference: ${error.digest}` : ""}
          </p>
          <button
            type="button"
            onClick={() => unstable_retry()}
            style={{
              backgroundColor: "#2451b8",
              color: "#ffffff",
              border: "none",
              borderRadius: "8px",
              padding: "10px 18px",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Reload app
          </button>
        </main>
      </body>
    </html>
  );
}
