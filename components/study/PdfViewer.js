"use client";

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
import { Icon } from "./ui.js";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const PAGE_GAP = 24;
const DRAW_AROUND = 2;
const PADDING = 28;
const BASE = { target: "pdf" };
const round3 = (n) => Math.round(n * 1000) / 1000;
const GO_TO_PAGE = "studylog:go-to-page";
const REDRAW_AFTER_MS = 150;

function viewChanged(a, b) {
  if (!a || !b) return a !== b;
  return (
    a.fromPage !== b.fromPage ||
    a.toPage !== b.toPage ||
    Math.abs(a.fromY - b.fromY) > 0.005 ||
    Math.abs(a.toY - b.toY) > 0.005
  );
}

export default function PdfViewer({ materialId, title }) {
  const { log } = useLogger();
  const scrollRef = useRef(null);
  const pageRefs = useRef(new Map());
  const lastLoggedPage = useRef(null);
  const scrollState = useRef({ moved: false, frac: 0 });
  const placeBefore = useRef(null);
  const lastView = useRef(null);

  const [pageCount, setPageCount] = useState(0);
  const [aspect, setAspect] = useState(1.414);
  const [boxWidth, setBoxWidth] = useState(600);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [loadError, setLoadError] = useState(null);

  const pageWidth = Math.max(200, Math.round((boxWidth - 2 * PADDING) * zoom));
  const pageHeight = Math.round(pageWidth * aspect);

  useEffect(() => {
    const el = scrollRef.current;
    let timer = null;
    let drawn = null;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (width === drawn) return;
        if (drawn !== null) {
          const room = el.scrollHeight - el.clientHeight;
          placeBefore.current = room > 0 ? el.scrollTop / room : 0;
        }
        drawn = width;
        setBoxWidth(width);
      }, REDRAW_AFTER_MS);
    });
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  const findCurrentPage = useCallback(() => {
    const el = scrollRef.current;
    const middle = el.scrollTop + el.clientHeight / 2;
    let found = 1;
    for (const [number, node] of pageRefs.current) {
      if (node && node.offsetTop <= middle) found = Math.max(found, number);
    }
    return found;
  }, []);

  const findView = useCallback(() => {
    const el = scrollRef.current;
    if (!el || pageRefs.current.size === 0) return null;
    const top = el.getBoundingClientRect().top + el.clientTop;
    const bottom = top + el.clientHeight;
    const pages = [...pageRefs.current.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([number, node]) => ({ number, box: node.getBoundingClientRect() }));
    const at = (y) => {
      for (const { number, box } of pages) {
        if (y < box.top) return { page: number, y: 0 };
        if (y <= box.bottom)
          return {
            page: number,
            y: box.height > 0 ? (y - box.top) / box.height : 0,
          };
      }
      return { page: pages.at(-1).number, y: 1 };
    };
    const from = at(top);
    const to = at(bottom);
    return {
      fromPage: from.page,
      fromY: round3(from.y),
      toPage: to.page,
      toY: round3(to.y),
    };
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
      if (document.visibilityState === "visible") {
        const view = findView();
        if (view && viewChanged(view, lastView.current)) {
          lastView.current = view;
          log("view", { ...BASE, ...view });
        }
      }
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
  }, [log, reportPage, findCurrentPage, findView]);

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

  useEffect(() => {
    const onGo = (e) => {
      const el = scrollRef.current;
      const node = pageRefs.current.get(Number(e.detail?.page));
      if (!el || !node) return;
      el.scrollTop +=
        node.getBoundingClientRect().top -
        el.getBoundingClientRect().top -
        PAGE_GAP / 2;
    };
    window.addEventListener(GO_TO_PAGE, onGo);
    return () => window.removeEventListener(GO_TO_PAGE, onGo);
  }, []);

  const changeZoom = (next) => {
    const el = scrollRef.current;
    const room = el.scrollHeight - el.clientHeight;
    placeBefore.current = room > 0 ? el.scrollTop / room : 0;
    setZoom(next);
    log("pdf_zoom", { ...BASE, page, zoom: next });
  };

  useLayoutEffect(() => {
    if (placeBefore.current === null) return;
    const el = scrollRef.current;
    el.scrollTop = placeBefore.current * (el.scrollHeight - el.clientHeight);
    placeBefore.current = null;
  }, [pageWidth]);

  const zoomIndex = ZOOM_STEPS.indexOf(zoom);

  const onLoadSuccess = async (pdf) => {
    setPageCount(pdf.numPages);
    try {
      const first = await pdf.getPage(1);
      const { width, height } = first.getViewport({ scale: 1 });
      setAspect(height / width);
    } catch {}
    log("marker", { ...BASE, label: "pdf_loaded", pageCount: pdf.numPages });
  };

  useEffect(() => {
    if (pageCount > 0) reportPage(1);
  }, [pageCount, reportPage]);

  useEffect(() => () => setCurrentPage(null), []);

  return (
    <section className="pdfPanel">
      <div className="panelToolbar">
        <div>
          <Icon name="file" />
          <b>{title || "Lecture"}</b>
        </div>
        <div className="pdfTools">
          <span>
            {pageCount > 0 ? `Page ${page} of ${pageCount}` : "Loading…"}
          </span>
          <button
            type="button"
            disabled={zoomIndex <= 0}
            onClick={() => changeZoom(ZOOM_STEPS[zoomIndex - 1])}
            aria-label="Zoom out"
          >
            −
          </button>
          <span className="zoomValue">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            disabled={zoomIndex >= ZOOM_STEPS.length - 1}
            onClick={() => changeZoom(ZOOM_STEPS[zoomIndex + 1])}
            aria-label="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            disabled={zoom === 1}
            onClick={() => changeZoom(1)}
          >
            Fit width
          </button>
        </div>
      </div>

      <div ref={scrollRef} data-log-target="pdf" className="pdfScroll">
        {loadError ? (
          <p className="pdfMessage">Could not load the PDF: {loadError}</p>
        ) : (
          <Document
            file={`/api/materials/${materialId}/file`}
            suspense={false}
            loading={<p className="pdfMessage">Loading the PDF…</p>}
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
                  className="pdfPage"
                  style={{
                    width: pageWidth,
                    height: pageHeight,
                    marginBottom: PAGE_GAP,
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
