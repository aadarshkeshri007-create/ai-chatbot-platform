"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { generateClientUuid } from "@/lib/client-uuid";
import { getDocumentLoadDiagnostics, getDocumentLoadUserMessage } from "@/lib/document-load-error";
import PageFrame from "@/components/PageFrame";
import PageHeader from "@/components/PageHeader";
import desk from "@/components/workspace/operations.module.css";
import Button from "@/components/Button";
import { FIELD_CONTROL_CLASS, StatusBadge } from "@/components/Field";

type Document = {
  id: string;
  file_name: string;
  file_path: string;
  file_type: string;
  file_size: number;
  status: string;
  created_at: string;
  chunk_count: number | null;
  processed_at: string | null;
  extraction_preview: string | null;
  processing_error: string | null;
};

const MAX_FILE_SIZE = 20 * 1024 * 1024;

const ALLOWED_TYPES = [
  "application/pdf",
  "text/plain",
  "text/markdown",
];

const FILE_ACCEPT = ".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown";

function resolveDocumentMimeType(file: File): string | null {
  if (ALLOWED_TYPES.includes(file.type)) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "text/markdown";
  if (lower.endsWith(".txt")) return "text/plain";
  return null;
}

const formatFileSize = (bytes: number) => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function UploadPage() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [documentsLoadState, setDocumentsLoadState] = useState<"loading" | "loaded" | "error">("loading");
  const [documentsLoadError, setDocumentsLoadError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(
    null,
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [processResult, setProcessResult] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadDocuments = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("documents")
        .select(
          "id, file_name, file_path, file_type, file_size, status, created_at, chunk_count, processed_at, extraction_preview, processing_error",
        )
        .order("created_at", {
          ascending: false,
        });

      if (error) {
        const diagnostics = getDocumentLoadDiagnostics(error);
        console.error("[documents.list] load-failed", diagnostics);
        setDocumentsLoadError(getDocumentLoadUserMessage(error));
        setDocumentsLoadState("error");
        return;
      }

      setDocuments(data ?? []);
      setDocumentsLoadState("loaded");
    } catch (loadError) {
      console.error("[documents.list] unexpected-load-failure", getDocumentLoadDiagnostics(loadError));
      setDocumentsLoadError(getDocumentLoadUserMessage(loadError));
      setDocumentsLoadState("error");
    }
  }, []);

  useEffect(() => {
    // This effect synchronizes the page with Supabase; state updates occur only after the async request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDocuments();
  }, [loadDocuments]);

  const uploadFiles = async (files: FileList | File[], options?: { autoProcess?: boolean }): Promise<string[]> => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) {
      return [];
    }

    setError("");
    setSuccess("");
    setProcessResult("");
    setUploading(true);
    const uploadedIds: string[] = [];

    try {
      const supabase = createClient();

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw new Error(
          "You must be logged in to upload documents.",
        );
      }

      for (const file of fileArray) {
        const mimeType = resolveDocumentMimeType(file);
        if (!mimeType) {
          throw new Error(
            `${file.name} is not a supported file type. Please upload PDF, TXT, or Markdown (.md) files.`,
          );
        }

        if (file.size > MAX_FILE_SIZE) {
          throw new Error(
            `${file.name} is larger than the 20 MB limit.`,
          );
        }

        const fileId = generateClientUuid();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-");
        const filePath = `${user.id}/${fileId}-${safeName}`;

        const { error: uploadError } =
          await supabase.storage
            .from("knowledge-base")
            .upload(filePath, file, {
              cacheControl: "3600",
              upsert: false,
              contentType: mimeType,
            });

        if (uploadError) {
          throw uploadError;
        }

        const {
          data: document,
          error: documentError,
        } = await supabase
          .from("documents")
          .insert({
            user_id: user.id,
            file_name: file.name,
            file_path: filePath,
            file_type: mimeType,
            file_size: file.size,
            status: "uploaded",
          })
          .select()
          .single();

        if (documentError) {
          await supabase.storage.from("knowledge-base").remove([filePath]);
          throw documentError;
        }

        setDocuments((prev) => [document, ...prev]);
        uploadedIds.push(document.id);
      }

      setSuccess(
        fileArray.length === 1
          ? "Document uploaded successfully."
          : `${fileArray.length} documents uploaded successfully.`,
      );
    } catch (error) {
      console.error("Error uploading document:", error);
      setError(
        error instanceof Error &&
          /not a supported file type|larger than the 20 MB limit|logged in to upload/i.test(
            error.message,
          )
          ? error.message
          : "Something went wrong while uploading. Please try again.",
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }

    if (options?.autoProcess && uploadedIds.length > 0) {
      for (const id of uploadedIds) {
        await handleProcessDocument(id);
      }
    }
    return uploadedIds;
  };

  const handleFileSelect = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    if (!event.target.files) return;
    await uploadFiles(event.target.files);
  };

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (uploading || !event.dataTransfer.files?.length) return;
    await uploadFiles(event.dataTransfer.files);
  };

  const handleProcessDocument = async (
    documentId: string,
  ) => {
    setError("");
    setSuccess("");
    setProcessResult("");
    setProcessingId(documentId);

    /*
     * Immediately show processing state in the UI.
     * The backend also persists this status in Supabase.
     */
    setDocuments((prev) =>
      prev.map((document) =>
        document.id === documentId
          ? {
            ...document,
            status: "processing",
          }
          : document,
      ),
    );

    try {
      const response = await fetch(
        "/api/documents/process",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            documentId,
          }),
        },
      );

      const result =
        await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
          "Failed to process document.",
        );
      }

      setProcessResult(
        `Success: ${result.message} Extracted ${result.extractedCharacters.toLocaleString()} characters, created ${result.chunkCount} chunks, and generated ${result.embeddingDimensions}-dimensional embeddings.`,
      );

      /*
       * Refresh the document list so the latest
       * processing status is visible.
       */
      const supabase = createClient();

      const { data, error } =
        await supabase
          .from("documents")
          .select(
            "id, file_name, file_path, file_type, file_size, status, created_at, chunk_count, processed_at, extraction_preview, processing_error",
          )
          .order("created_at", {
            ascending: false,
          });

      if (!error) {
        setDocuments(data ?? []);
      }
    } catch (error) {
      console.error(
        "Error processing document:",
        error,
      );

      /*
       * Show failed state immediately if the API
       * reports an error.
       */
      setDocuments((prev) =>
        prev.map((document) =>
          document.id === documentId
            ? {
              ...document,
              status: "failed",
            }
            : document,
        ),
      );

      setError(
        error instanceof Error && error.message
          ? error.message
          : "Document processing failed. Please try again.",
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteDocument = async (
    documentId: string,
  ) => {
    setPendingDeleteId(null);
    setError("");
    setSuccess("");
    setProcessResult("");
    setDeletingId(documentId);

    try {
      const response = await fetch(
        "/api/documents/delete",
        {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            documentId,
          }),
        },
      );

      const result =
        await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
          "Failed to delete document.",
        );
      }

      setDocuments((prev) =>
        prev.filter(
          (document) =>
            document.id !== documentId,
        ),
      );

      setSuccess(
        "Document deleted successfully.",
      );
    } catch (error) {
      console.error(
        "Error deleting document:",
        error,
      );

      setError(
        "Document deletion failed. Please try again.",
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleLoadSampleHandbook = async () => {
    if (uploading || loadingSample) return;
    setError("");
    setSuccess("");
    setProcessResult("");
    setLoadingSample(true);
    try {
      const response = await fetch("/samples/alderwake-handbook.pdf");
      if (!response.ok) throw new Error("Unable to load the sample handbook file.");
      const blob = await response.blob();
      const sampleFile = new File([blob], "alderwake-handbook.pdf", {
        type: "application/pdf",
      });
      await uploadFiles([sampleFile], { autoProcess: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load sample handbook.");
    } finally {
      setLoadingSample(false);
    }
  };

  const handleCreateQuickNote = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanTitle = noteTitle.trim();
    const cleanBody = noteContent.trim();
    if (!cleanTitle || !cleanBody) {
      setError("Enter both a title and content for your quick FAQ or note.");
      return;
    }
    setSavingNote(true);
    try {
      const slug = cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "faq-note";
      const file = new File([`# ${cleanTitle}\n\n${cleanBody}\n`], `${slug}.md`, {
        type: "text/markdown",
      });
      const ids = await uploadFiles([file], { autoProcess: true });
      if (ids.length > 0) {
        setNoteTitle("");
        setNoteContent("");
        setNoteOpen(false);
      }
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <PageFrame>
      <div className="mx-auto max-w-5xl">
        <PageHeader
          title="Knowledge base"
          description="Upload PDF, TXT, or Markdown guides — or add a quick Q&A note — so your assistant answers with exact citations."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                loading={loadingSample}
                disabled={uploading}
                onClick={() => void handleLoadSampleHandbook()}
              >
                {loadingSample ? "Loading sample…" : "Load sample handbook"}
              </Button>
              <Link href="/chat" className="inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-3 text-sm font-semibold text-[var(--accent-link)] hover:bg-[var(--accent-soft)]">
                Test in chat
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
              </Link>
            </div>
          }
        />

        <section className="mb-8" aria-labelledby="upload-heading">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => void handleDrop(e)}
            data-dragging={isDragging}
            data-uploading={uploading}
            className={`${desk.dropZone} overflow-hidden`}
          >
            <div className="flex flex-col items-start gap-5 p-6 sm:flex-row sm:items-center sm:p-7">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--accent-link)]"
              aria-hidden="true"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 16V4M7 9l5-5 5 5" />
                <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              </svg>
            </div>

            <div className="min-w-0 flex-1">
              <h2 id="upload-heading" className="text-lg font-semibold tracking-[-0.022em] text-[var(--text-primary)]">
                {uploading
                  ? "Uploading your documents…"
                  : isDragging
                    ? "Drop PDF, TXT, or Markdown files"
                    : "Add documents"}
              </h2>
              <p className="mt-1 max-w-[54ch] text-sm leading-6 text-[var(--text-secondary)]">
                {uploading
                  ? "Your files will appear in the library when the upload finishes."
                  : "Drag PDF, TXT, or Markdown (.md) files here, up to 20 MB each — or paste quick Q&A pairs below."}
              </p>

              {uploading && (
                <div className="mt-4 max-w-sm">
                  <div className="relative h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                    <div className="absolute inset-y-0 left-0 w-1/2 animate-[uploading_1.4s_ease-in-out_infinite] rounded-full bg-[var(--accent)]" />
                  </div>
                </div>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
              <Button
                variant="primary"
                loading={uploading}
                disabled={loadingSample}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? "Uploading…" : "Choose files"}
              </Button>
              <button
                type="button"
                onClick={() => setNoteOpen((open) => !open)}
                className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-[var(--accent-link)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
              >
                {noteOpen ? "Hide note editor" : "+ Write FAQ / note"}
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept={FILE_ACCEPT}
              multiple
              onChange={handleFileSelect}
              className="sr-only"
              aria-label="Choose documents to upload"
            />
            </div>

            <ol className={desk.processGuide} aria-label="Document workflow">
              <li><strong>1. Upload PDF, TXT, or MD</strong></li>
              <li>2. Process the text</li>
              <li>3. Test an answer in chat</li>
            </ol>
          </div>

          {noteOpen && (
            <form
              onSubmit={(e) => void handleCreateQuickNote(e)}
              className="workspace-surface mt-4 space-y-4 p-5 sm:p-6 animate-reveal"
            >
              <div>
                <h3 className="text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  Quick FAQ or policy note
                </h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Saved as a Markdown file and indexed immediately so you can test answers without preparing a PDF.
                </p>
              </div>
              <div>
                <label htmlFor="quick-note-title" className="text-[13px] font-medium text-[var(--text-primary)]">
                  Title
                </label>
                <input
                  id="quick-note-title"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="e.g., Shipping and returns FAQ"
                  maxLength={120}
                  required
                  className={`${FIELD_CONTROL_CLASS} mt-1.5`}
                />
              </div>
              <div>
                <label htmlFor="quick-note-body" className="text-[13px] font-medium text-[var(--text-primary)]">
                  Content (plain text or Markdown)
                </label>
                <textarea
                  id="quick-note-body"
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  rows={5}
                  placeholder={"Q: What are your business hours?\nA: Monday to Friday, 9 AM – 6 PM IST.\n\nQ: What is your return window?\nA: Eligible items can be returned within 30 days of delivery."}
                  required
                  className={`${FIELD_CONTROL_CLASS} mt-1.5 resize-y`}
                />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setNoteOpen(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="primary" type="submit" loading={savingNote || uploading}>
                  {savingNote ? "Saving & indexing…" : "Save & index note"}
                </Button>
              </div>
            </form>
          )}

          {error && (
            <p role="alert" className="mt-4 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] px-4 py-3 text-sm text-[var(--error)] animate-reveal">
              {error}
            </p>
          )}
          {success && (
            <p role="status" aria-live="polite" className="mt-4 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--success)_28%,var(--border))] bg-[var(--success-soft)] px-4 py-3 text-sm text-[var(--success)] animate-reveal">
              {success}
            </p>
          )}
          {processResult && (
            <p role="status" aria-live="polite" className="mt-4 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--accent)_28%,var(--border))] bg-[var(--accent-soft)] px-4 py-3 text-sm text-[var(--accent-link)] animate-reveal">
              {processResult}
            </p>
          )}
        </section>

        <section className="mb-8" aria-labelledby="library-heading">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2.5">
            <div>
            <h2 id="library-heading" className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Document library
            </h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">Process new documents to make them available to your assistant.</p>
            </div>
            {documentsLoadState === "loaded" && (
              <span className="pt-1 text-sm tabular-nums text-[var(--text-secondary)]">
                {documents.length} {documents.length === 1 ? "file" : "files"} · {documents.filter((document) => document.status === "processed").length} indexed
              </span>
            )}
          </div>

          {documentsLoadState === "loading" ? (
            <div role="status" aria-label="Loading your documents" className="surface divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius-panel)]">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="flex items-center gap-3">
                    <div className="skeleton h-9 w-9 rounded-[var(--radius-control)]" />
                    <div className="space-y-2">
                      <div className="skeleton h-4 w-44 rounded" />
                      <div className="skeleton h-3 w-28 rounded" />
                    </div>
                  </div>
                  <div className="skeleton h-8 w-24 rounded-[var(--radius-control)]" />
                </div>
              ))}
            </div>
          ) : documentsLoadState === "error" ? (
            <div role="alert" className="rounded-[var(--radius-panel)] border border-[color-mix(in_srgb,var(--error)_28%,var(--border))] bg-[var(--error-soft)] px-5 py-5 text-sm text-[var(--error)]">
              <p>{documentsLoadError}</p>
              <Button
                size="sm"
                variant="danger"
                className="mt-3"
                onClick={() => {
                  setDocumentsLoadState("loading");
                  void loadDocuments();
                }}
              >
                Retry loading documents
              </Button>
            </div>
          ) : documents.length === 0 ? (
            <div className="surface rounded-[var(--radius-panel)] px-6 py-10 text-center">
              <p className="text-sm font-semibold text-[var(--text-primary)]">No documents uploaded yet</p>
              <p className="mx-auto mt-1.5 max-w-[46ch] text-sm leading-6 text-[var(--text-secondary)]">
                Start with a returns policy, a product FAQ, or load the bundled Alderwake sample handbook to try real cited answers right away.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  loading={loadingSample}
                  disabled={uploading}
                  onClick={() => void handleLoadSampleHandbook()}
                >
                  {loadingSample ? "Loading & indexing…" : "Load sample handbook"}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setNoteOpen(true)}
                >
                  Write FAQ / note
                </Button>
              </div>
            </div>
          ) : (
            <div className="surface divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius-panel)]">
              {documents.map((document) => {
                const isConfirming = pendingDeleteId === document.id;
                const isBusy = processingId === document.id || deletingId === document.id;
                return (
                  <div
                    key={document.id}
                    className="px-4 py-4 transition-colors hover:bg-[var(--background)]/45 sm:px-5"
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start sm:gap-4">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-[var(--surface-muted)] text-[var(--accent-link)]" aria-hidden="true">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <line x1="16" y1="13" x2="8" y2="13" />
                            <line x1="16" y1="17" x2="8" y2="17" />
                          </svg>
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {document.file_name}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                            {formatFileSize(document.file_size)}
                            {document.status === "processed" && typeof document.chunk_count === "number"
                              ? ` · ${document.chunk_count} chunks`
                              : ""}
                            {document.status === "processed" && document.processed_at
                              ? ` · Indexed ${new Date(document.processed_at).toLocaleDateString()}`
                              : ""}
                          </p>

                          {document.status === "processing" && (
                            <div className="mt-3 max-w-xs">
                              <div className="mb-1 flex items-center justify-between text-[11px]">
                                <span className="font-medium text-[var(--accent-link)]">Indexing chunks…</span>
                                <span className="text-[var(--text-muted)]">In progress</span>
                              </div>
                              <div className="relative h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                                <div className="absolute inset-y-0 left-0 w-1/2 animate-[loading_1.5s_ease-in-out_infinite] rounded-full bg-[var(--accent)]" />
                              </div>
                            </div>
                          )}

                          {document.status === "failed" && (
                            <p className="mt-2 text-xs font-medium text-[var(--error)]">
                              {document.processing_error || "Processing failed. You can retry."}
                            </p>
                          )}

                          {document.status === "processed" && document.extraction_preview && (
                            <details className="mt-2.5 max-w-2xl rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)]/60 px-3 py-2 text-xs">
                              <summary className="cursor-pointer font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                                View extracted text preview
                              </summary>
                              <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap leading-5 text-[var(--text-secondary)] scrollbar-thin">
                                {document.extraction_preview}
                              </p>
                            </details>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2 pt-1 sm:justify-end sm:pt-0">
                        {document.status === "processing" ? (
                          <StatusBadge tone="accent" dot>Processing</StatusBadge>
                        ) : document.status === "processed" ? (
                          <StatusBadge tone="success" dot>Indexed</StatusBadge>
                        ) : document.status === "failed" ? (
                          <StatusBadge tone="error" dot>Failed</StatusBadge>
                        ) : (
                          <StatusBadge tone="brass">Needs processing</StatusBadge>
                        )}

                        {isConfirming ? (
                          <div className="flex items-center gap-1.5 animate-reveal">
                            <Button
                              size="sm"
                              variant="danger"
                              loading={deletingId === document.id}
                              onClick={() => void handleDeleteDocument(document.id)}
                            >
                              Confirm delete
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setPendingDeleteId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant={document.status === "processed" ? "secondary" : "primary"}
                              loading={processingId === document.id}
                              disabled={isBusy || document.status === "processing"}
                              onClick={() => void handleProcessDocument(document.id)}
                            >
                              {processingId === document.id
                                ? "Processing…"
                                : document.status === "failed"
                                  ? "Retry"
                                  : document.status === "processed"
                                    ? "Reprocess"
                                    : "Process"}
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={isBusy}
                              onClick={() => setPendingDeleteId(document.id)}
                            >
                              Delete
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </PageFrame>
  );
}
