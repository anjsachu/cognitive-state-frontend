"use client";

// components/study/PdfViewer.js
// Shows the lecture PDF and records how the learner reads it:
// - which page is on screen (pdf_page), each time it changes
// - scrolling (scroll), at most once per second
// - zooming in and out (pdf_zoom)
// - selecting and copying text from the PDF (selection, copy)
// Pages far from the screen are not drawn, so long PDFs stay fast.
//
// Load this file through PdfPane.js: the PDF library only works in the browser.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/TextLayer.css";
import { useLogger } from "./LoggerProvider.js";
import { setCurrentPage } from "../../lib/client/position.js";

// Must be set in the same file that renders <Document> (see the react-pdf docs)
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const PAGE_GAP = 16; // px between pages
const DRAW_AROUND = 2; // draw this many pages above and below the current one
const PADDING = 16;
const BASE = { target: "pdf" };

const toolbarButton = { padding: "4px 10px", fontSize: 14, cursor: "pointer" };
// position: relative makes each page's offsetTop count from the top of this box
const scrollBoxStyle = {
  flex: 1,
  minHeight: 0,
  overflow: "auto",
  background: "#f2f2f2",
  padding: PADDING,
  position: "relative",
};

export default function PdfViewer({ materialId }) {
  const { log } = useLogger();
  const scrollRef = useRef(null);
  const pageRefs = useRef(new Map());
  const lastLoggedPage = useRef(null);
  const scrollState = useRef({ moved: false, frac: 0 });
  const fracBeforeZoom = useRef(null);

  const [pageCount, setPageCount] = useState(0);
  const [aspect, setAspect] = useState(1.414); // page height / width, from page 1
  const [boxWidth, setBoxWidth] = useState(600);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [loadError, setLoadError] = useState(null);

  const pageWidth = Math.max(200, Math.round((boxWidth - 2 * PADDING) * zoom));
  const pageHeight = Math.round(pageWidth * aspect);

  // ----- width of the viewer: pages fill it at zoom 1 -----
  useEffect(() => {
    const el = scrollRef.current;
    const observer = new ResizeObserver(([entry]) =>
      setBoxWidth(entry.contentRect.width),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // ----- which page is in the middle of the viewer -----
  const findCurrentPage = useCallback(() => {
    const el = scrollRef.current;
    const middle = el.scrollTop + el.clientHeight / 2;
    let found = 1;
    for (const [number, node] of pageRefs.current) {
      if (node && node.offsetTop <= middle) found = Math.max(found, number);
    }
    return found;
  }, []);

  const reportPage = useCallback(
    (number) => {
      setPage(number);
      setCurrentPage(number);
      if (number !== lastLoggedPage.current && pageCount > 0) {
        lastLoggedPage.current = number;
        log("pdf_page", { ...BASE, page: number, pageCount });
      }
    },
    [log, pageCount],
  );

  // ----- scrolling -----
  useEffect(() => {
    const el = scrollRef.current;
    const onScroll = () => {
      const room = el.scrollHeight - el.clientHeight;
      scrollState.current = {
        moved: true,
        frac: room > 0 ? el.scrollTop / room : 0,
      };
      reportPage(findCurrentPage());
    };
    const everySecond = setInterval(() => {
      if (!scrollState.current.moved) return;
      scrollState.current.moved = false;
      log("scroll", {
        ...BASE,
        page: findCurrentPage(),
        scrollFrac: Math.round(scrollState.current.frac * 1000) / 1000,
      });
    }, 1000);

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      clearInterval(everySecond);
    };
  }, [log, reportPage, findCurrentPage]);

  // ----- selecting and copying text in the PDF -----
  useEffect(() => {
    const el = scrollRef.current;
    const onMouseUp = (e) => {
      const selected = document.getSelection()?.toString() ?? "";
      if (selected.trim())
        log(
          "selection",
          { ...BASE, page: findCurrentPage(), selLen: selected.length },
          e.timeStamp,
        );
    };
    const onCopy = (e) => {
      const selected = document.getSelection()?.toString() ?? "";
      log(
        "copy",
        { ...BASE, page: findCurrentPage(), selLen: selected.length },
        e.timeStamp,
      );
    };
    el.addEventListener("mouseup", onMouseUp);
    el.addEventListener("copy", onCopy);
    return () => {
      el.removeEventListener("mouseup", onMouseUp);
      el.removeEventListener("copy", onCopy);
    };
  }, [log, findCurrentPage]);

  // ----- zoom: keep the same place in the document -----
  const changeZoom = (next) => {
    const el = scrollRef.current;
    const room = el.scrollHeight - el.clientHeight;
    fracBeforeZoom.current = room > 0 ? el.scrollTop / room : 0;
    setZoom(next);
    log("pdf_zoom", { ...BASE, page, zoom: next });
  };
  useLayoutEffect(() => {
    if (fracBeforeZoom.current === null) return;
    const el = scrollRef.current;
    el.scrollTop = fracBeforeZoom.current * (el.scrollHeight - el.clientHeight);
    fracBeforeZoom.current = null;
  }, [zoom]);

  const zoomIndex = ZOOM_STEPS.indexOf(zoom);

  // ----- loading -----
  const onLoadSuccess = async (pdf) => {
    setPageCount(pdf.numPages);
    try {
      const first = await pdf.getPage(1);
      const { width, height } = first.getViewport({ scale: 1 });
      setAspect(height / width);
    } catch {
      // keep the A4 default
    }
    log("marker", { ...BASE, label: "pdf_loaded", pageCount: pdf.numPages });
  };

  useEffect(() => {
    if (pageCount > 0) reportPage(1);
  }, [pageCount, reportPage]);

  useEffect(() => () => setCurrentPage(null), []);

  return (
    <section
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        border: "1px solid #ccc",
        borderRadius: 8,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "6px 10px",
          borderBottom: "1px solid #ddd",
          fontSize: 14,
        }}
      >
        <span style={{ flex: 1 }}>
          {pageCount > 0 ? `Page ${page} of ${pageCount}` : "Loading…"}
        </span>
        <button
          type="button"
          style={toolbarButton}
          disabled={zoomIndex <= 0}
          onClick={() => changeZoom(ZOOM_STEPS[zoomIndex - 1])}
          aria-label="Zoom out"
        >
          −
        </button>
        <span style={{ minWidth: 44, textAlign: "center" }}>
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          style={toolbarButton}
          disabled={zoomIndex >= ZOOM_STEPS.length - 1}
          onClick={() => changeZoom(ZOOM_STEPS[zoomIndex + 1])}
          aria-label="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          style={toolbarButton}
          disabled={zoom === 1}
          onClick={() => changeZoom(1)}
        >
          Fit width
        </button>
      </div>

      <div ref={scrollRef} data-log-target="pdf" style={scrollBoxStyle}>
        {loadError ? (
          <p style={{ color: "#b00020" }}>
            Could not load the PDF: {loadError}
          </p>
        ) : (
          <Document
            file={`/api/materials/${materialId}/file`}
            suspense={false}
            loading={<p>Loading the PDF…</p>}
            onLoadSuccess={onLoadSuccess}
            onLoadError={(err) => setLoadError(err.message)}
          >
            {Array.from({ length: pageCount }, (_, i) => {
              const number = i + 1;
              const draw = Math.abs(number - page) <= DRAW_AROUND;
              return (
                <div
                  key={number}
                  ref={(node) => {
                    if (node) pageRefs.current.set(number, node);
                    else pageRefs.current.delete(number);
                  }}
                  data-page={number}
                  style={{
                    width: pageWidth,
                    height: pageHeight,
                    margin: `0 auto ${PAGE_GAP}px`,
                    background: "#fff",
                    boxShadow: "0 1px 3px rgba(0,0,0,0.15)",
                    overflow: "hidden",
                  }}
                >
                  {draw && (
                    <Page
                      pageNumber={number}
                      width={pageWidth}
                      suspense={false}
                      renderAnnotationLayer={false}
                      loading={null}
                    />
                  )}
                </div>
              );
            })}
          </Document>
        )}
      </div>
    </section>
  );
}
