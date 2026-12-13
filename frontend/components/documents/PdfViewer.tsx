"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, Download, FileWarning, Maximize, Minus, Plus, Search, Shrink } from "lucide-react";
import { downloadProtectedFile, fetchProtectedFile } from "@/lib/api";
import type { DocumentItem } from "@/types";
import type { PdfText } from "./pdf-evidence";
import "./pdf-viewer.css";

interface Props {
  document: DocumentItem;
  target: PdfText | undefined;
  sourceRequest?: number;
  onText: (text: PdfText[] | null) => void;
}

export function PdfViewer({ document: file, target, sourceRequest, onText }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textContainer = useRef<HTMLDivElement>(null);
  const textEngine = useRef<typeof import("pdfjs-dist") | null>(null);
  const [textDivs, setTextDivs] = useState<HTMLElement[]>([]);
  const [glyphBox, setGlyphBox] = useState<CSSProperties | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [image, setImage] = useState("");
  const [pages, setPages] = useState<PdfText[]>([]);
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [fit, setFit] = useState(true);
  const [zoom, setZoom] = useState(100);
  const [width, setWidth] = useState(0);
  const [painted, setPainted] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [resultIndex, setResultIndex] = useState(-1);
  const pdfType = file.mime_type === "application/pdf";
  const path = `/api/v1/documents/${file.id}/content`;

  useEffect(() => {
    let disposed = false;
    let objectUrl = "";
    let closePdf: (() => Promise<void>) | undefined;
    const request = new AbortController();
    onText(null);
    async function load() {
      const source = await fetchProtectedFile(path, request.signal);
      if (disposed) return;
      if (!pdfType) {
        objectUrl = URL.createObjectURL(source);
        setImage(objectUrl);
        onText([]);
        return;
      }
      // Load PDF.js as a native module. Its prebuilt bundle uses its own Webpack runtime.
      const moduleUrl = new URL("pdfjs-dist/build/pdf.mjs", import.meta.url).toString();
      const library = await import(/* webpackIgnore: true */ moduleUrl) as typeof import("pdfjs-dist");
      if (disposed) return;
      textEngine.current = library;
      library.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const task = library.getDocument({ data: await source.arrayBuffer(), isEvalSupported: false, enableXfa: false });
      if (disposed) { await task.destroy(); return; }
      closePdf = () => task.destroy();
      const loaded = await task.promise;
      if (disposed) return;
      setPdf(loaded);
      const text: PdfText[] = [];
      for (let i = 1; i <= loaded.numPages && !disposed; i++) {
        const sourcePage = await loaded.getPage(i);
        const sourceViewport = sourcePage.getViewport({ scale: 1 });
        const content = await sourcePage.getTextContent();
        content.items.forEach((item, index) => {
          if (!("str" in item) || !item.str.trim()) return;
          const transform = library.Util.transform(sourceViewport.transform, item.transform);
          const height = Math.hypot(transform[2], transform[3]);
          const angle = Math.atan2(transform[1], transform[0]);
          const style = content.styles[item.fontName];
          const ascent = height * (style?.ascent ?? (style?.descent ? 1 + style.descent : .82));
          text.push({
            page: i, index, text: item.str, width: item.width, height, angle,
            left: transform[4] + Math.sin(angle) * ascent,
            top: transform[5] - Math.cos(angle) * ascent,
          });
        });
      }
      if (!disposed) { setPages(text); onText(text); }
    }
    load().catch(() => {
      if (!disposed) { setError("The stored file could not be opened."); onText([]); }
    });
    return () => {
      disposed = true;
      request.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      void closePdf?.().catch(() => undefined);
    };
  }, [path, pdfType, onText]);

  useEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (target) {
      setPageNumber(target.page);
      setResultIndex(-1);
    }
  }, [target, sourceRequest]);

  useEffect(() => {
    let disposed = false;
    if (pdf) {
      pdf.getPage(pageNumber).then((item) => { if (!disposed) setPage(item); })
        .catch(() => { if (!disposed) setError("This page could not be loaded."); });
    }
    return () => { disposed = true; };
  }, [pdf, pageNumber]);

  const scale = page && fit ? Math.min((Math.max(width - 32, 200)) / page.getViewport({ scale: 1 }).width, 1.35) : zoom / 100;
  const dimensions = page?.getViewport({ scale });
  useEffect(() => {
    const surface = canvas.current;
    if (!page || !surface || page.pageNumber !== pageNumber) return;
    const output = Math.min(window.devicePixelRatio || 1, 2);
    const pageViewport = page.getViewport({ scale });
    surface.width = Math.ceil(pageViewport.width * output);
    surface.height = Math.ceil(pageViewport.height * output);
    setPainted(false);
    const task = page.render({
      canvas: surface,
      viewport: pageViewport,
      transform: [output, 0, 0, output, 0, 0],
    });
    task.promise.then(() => setPainted(true)).catch((cause: Error) => {
      if (cause.name !== "RenderingCancelledException") setError("This page could not be rendered.");
    });
    return () => task.cancel();
  }, [page, pageNumber, scale]);

  useEffect(() => {
    const surface = textContainer.current;
    const TextLayer = textEngine.current?.TextLayer;
    if (!page || !surface || !TextLayer || page.pageNumber !== pageNumber) return;
    let disposed = false;
    surface.replaceChildren();
    setTextDivs([]);
    const layer = new TextLayer({
      textContentSource: page.streamTextContent(),
      container: surface,
      viewport: page.getViewport({ scale }),
    });
    layer.render().then(() => {
      if (!disposed) setTextDivs(layer.textDivs);
    }).catch(() => undefined);
    return () => { disposed = true; layer.cancel(); };
  }, [page, pageNumber, scale]);

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? pages.filter((run) => run.text.toLowerCase().includes(term)) : [];
  }, [pages, query]);
  const searchTarget = results[resultIndex];
  const highlight = searchTarget || target;
  const showHighlight = painted && highlight?.page === page?.pageNumber && highlight?.page === pageNumber;
  useEffect(() => {
    const segment = highlight?.range;
    const surface = textContainer.current;
    const chunk = highlight && textDivs[highlight.index]?.firstChild;
    if (!showHighlight || !segment || !surface || !chunk || chunk.textContent?.length !== highlight.text.length) {
      setGlyphBox(null);
      return;
    }
    const range = window.document.createRange();
    range.setStart(chunk, segment[0]);
    range.setEnd(chunk, segment[1]);
    const rect = range.getBoundingClientRect();
    const box = surface.getBoundingClientRect();
    setGlyphBox({ left: rect.left - box.left, top: rect.top - box.top, width: rect.width, height: rect.height });
  }, [highlight, showHighlight, textDivs]);

  useEffect(() => {
    const container = viewport.current;
    const hit = marker.current;
    if (!showHighlight || !container || !hit) return;
    const a = container.getBoundingClientRect();
    const b = hit.getBoundingClientRect();
    if (b.top < a.top + 20 || b.bottom > a.bottom - 20) {
      container.scrollTop += b.top - a.top - a.height * .35;
    }
    if (b.left < a.left || b.right > a.right) container.scrollLeft += b.left - a.left - 20;
  }, [highlight, showHighlight, glyphBox, sourceRequest]);

  function updateZoom(delta: number) {
    setZoom(Math.min(240, Math.max(35, Math.round(scale * 100) + delta)));
    setFit(false);
  }

  function findNext() {
    if (!results.length) return;
    const next = (resultIndex + 1) % results.length;
    setResultIndex(next);
    setPageNumber(results[next].page);
  }

  return (
    <div className="pdf-view" ref={view}>
      <div className="pdf-controls">
        {pdf && <>
          <div className="pdf-controls-group">
            <button className="fp-icon" disabled={pageNumber <= 1} onClick={() => setPageNumber(pageNumber - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
            <select aria-label="PDF page" value={pageNumber} onChange={(event) => setPageNumber(Number(event.target.value))}>
              {Array.from({ length: pdf.numPages }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select><span>/ {pdf.numPages}</span>
            <button className="fp-icon" disabled={pageNumber >= pdf.numPages} onClick={() => setPageNumber(pageNumber + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
          </div>
          <div className="pdf-controls-group">
            <button className="fp-icon" onClick={() => updateZoom(-15)} aria-label="Zoom out"><Minus size={15} /></button>
            <span className="pdf-zoom">{Math.round(scale * 100)}%</span>
            <button className="fp-icon" onClick={() => updateZoom(15)} aria-label="Zoom in"><Plus size={15} /></button>
            <button className="fp-icon" onClick={() => setFit(true)} aria-label="Fit to width" aria-pressed={fit}><Shrink size={15} /></button>
          </div>
          <form className="pdf-find" onSubmit={(event) => { event.preventDefault(); findNext(); }}>
            <input aria-label="Find in PDF" placeholder="Find in PDF" value={query} onChange={(event) => { setQuery(event.target.value); setResultIndex(-1); }} />
            <button className="fp-icon" aria-label="Find next match" type="submit"><Search size={13} /></button>
            {query.trim() && <small aria-live="polite">{resultIndex < 0 ? results.length : `${resultIndex + 1}/${results.length}`}</small>}
          </form>
        </>}
        <div className="pdf-controls-group pdf-download">
          <button className="fp-icon" onClick={() => {
            const task = window.document.fullscreenElement ? window.document.exitFullscreen() : view.current?.requestFullscreen();
            void task?.catch(() => setError("Full screen is unavailable."));
          }} aria-label="Toggle full screen"><Maximize size={15} /></button>
          <button className="fp-icon" onClick={() => { void downloadProtectedFile(path, file.file_name).catch(() => setError("Download failed.")); }} aria-label="Download document"><Download size={15} /></button>
        </div>
      </div>
      <div className="pdf-viewport" ref={viewport}>
        {error && <p role="alert" className="pdf-message"><FileWarning size={19} /> {error}</p>}
        {dimensions ? <div className="pdf-paper" style={{ width: dimensions.width, height: dimensions.height, "--total-scale-factor": scale } as CSSProperties}>
          <canvas ref={canvas} aria-label={`${file.file_name}, page ${pageNumber}`} />
          <div className="pdf-text-layer" ref={textContainer} aria-label="PDF page text" />
          {showHighlight && highlight && (!highlight.range || glyphBox) && <span
            ref={marker}
            data-pdf-evidence={searchTarget ? undefined : "true"}
            className="pdf-highlight"
            title={highlight.text}
            style={glyphBox || {
              left: highlight.left * scale, top: highlight.top * scale,
              width: highlight.width * scale, height: highlight.height * scale,
              transform: `rotate(${highlight.angle}rad)`,
            }}
          />}
        </div> : image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="pdf-image" src={image} alt={file.file_name} />
        ) : !error && <p role="status" className="pdf-message">Opening document…</p>}
      </div>
    </div>
  );
}
