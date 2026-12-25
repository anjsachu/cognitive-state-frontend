"use client";

// components/study/PdfViewer.js
// Shows the lecture PDF and records how the learner reads it:
// - which page is on screen (pdf_page), each time it changes
// - what is on screen (view): the top and bottom of the screen as page and position on that page
//   (0 = top, 1 = bottom), each time it changes, at most once per second, only while the study
//   tab is visible. With the content map this tells which sections were on screen (Reading.js).
// - scrolling (scroll), at most once per second
// - zooming in and out (pdf_zoom)
// - selecting and copying text from the PDF (selection, copy)
// Pages far from the screen are not drawn, so long PDFs stay fast.
// "Go to page" (the browser event studylog:go-to-page, { page }, e.g. from a recap in Lessons.js)
// scrolls that page to the top; the scrolling is recorded as usual.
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
import { Icon } from "./ui.js";

// Must be set in the same file that renders <Document> (see the react-pdf docs)
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const PAGE_GAP = 24; // px between pages
const DRAW_AROUND = 2; // draw this many pages above and below the current one
const PADDING = 28; // same as .pdfScroll in study.css
const BASE = { target: "pdf" };
const round3 = (n) => Math.round(n * 1000) / 1000;
const GO_TO_PAGE = "studylog:go-to-page"; // the same as in Lessons.js

// Has the part of the lecture on screen changed (more than a tiny scroll)?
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
  const fracBeforeZoom = useRef(null);
  const lastView = useRef(null);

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

  // ----- what is on screen: the top and bottom of the viewer as page and position on the page -----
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
        if (y < box.top) return { page: number, y: 0 }; // in the gap above this page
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
      // what is on screen, when it changed (scrolling, zooming, resizing, the PDF appearing)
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

  // ----- "Go to page": that page at the top -----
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
