"use client";

import { useEffect, useRef } from "react";

const LAYER = {
  mesh: 0,
  eyes: 1,
  iris: 2,
  headPose: 3,
  mouth: 4,
  movement: 5,
  box: 6,
};

const ACCENT = "#b6f082";
const AMBER = "#e5bc73";
const CYAN = "#9de8dc";
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

export default function FaceOverlay({ frameRef, connectionsRef, layers }) {
  const canvasRef = useRef(null);
  const layersRef = useRef(layers);
  useEffect(() => {
    layersRef.current = layers;
  }, [layers]);

  useEffect(() => {
    let raf = 0;

    function draw() {
      raf = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) return;

      // Match the canvas resolution to its size on screen.
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (
        canvas.width !== Math.round(width * dpr) ||
        canvas.height !== Math.round(height * dpr)
      ) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      const frame = frameRef.current;
      const connections = connectionsRef.current;
      const on = layersRef.current;
      if (
        !frame?.landmarks ||
        !connections ||
        performance.now() - frame.t > 500
      )
        return;
      const lm = frame.landmarks;

      // The video is shown with object-fit: cover and mirrored, so landmark
      // coordinates need the same crop and flip.
      const scale = Math.max(
        width / frame.videoWidth,
        height / frame.videoHeight,
      );
      const offsetX = (width - frame.videoWidth * scale) / 2;
      const offsetY = (height - frame.videoHeight * scale) / 2;
      const P = (index) => [
        offsetX + (1 - lm[index].x) * frame.videoWidth * scale,
        offsetY + lm[index].y * frame.videoHeight * scale,
      ];

      const stroke = (list, color, lineWidth) => {
        context.beginPath();
        for (const { start, end } of list) {
          if (!lm[start] || !lm[end]) continue;
          const [x1, y1] = P(start);
          const [x2, y2] = P(end);
          context.moveTo(x1, y1);
          context.lineTo(x2, y2);
        }
        context.strokeStyle = color;
        context.lineWidth = lineWidth;
        context.stroke();
      };

      if (on[LAYER.mesh]) {
        stroke(connections.tesselation, "rgba(182,240,130,.22)", 0.5);
        stroke(connections.faceOval, "rgba(182,240,130,.5)", 1);
      }

      if (on[LAYER.eyes]) {
        // Turns amber while the eyes count as closed, so blinks are visible.
        const color = frame.eyesClosed ? AMBER : ACCENT;
        stroke(connections.leftEye, color, 1.4);
        stroke(connections.rightEye, color, 1.4);
        stroke(connections.leftEyebrow, "rgba(182,240,130,.6)", 1);
        stroke(connections.rightEyebrow, "rgba(182,240,130,.6)", 1);
      }

      if (on[LAYER.mouth]) stroke(connections.lips, CYAN, 1.3);

      if (on[LAYER.iris] && lm.length >= 478 && !frame.eyesClosed) {
        const eyes = [
          [33, 133],
          [362, 263],
        ];
        for (const [center, edgeA, edgeB] of [
          [468, 469, 471],
          [473, 474, 476],
        ]) {
          const [cx, cy] = P(center);
          const [ax, ay] = P(edgeA);
          const [bx, by] = P(edgeB);
          const radius = Math.hypot(ax - bx, ay - by) / 2;
          context.beginPath();
          context.arc(cx, cy, radius, 0, Math.PI * 2);
          context.strokeStyle = CYAN;
          context.lineWidth = 1.2;
          context.stroke();

          // Gaze line: how far the iris sits from the middle of its eye.
          let best = null;
          for (const [cornerA, cornerB] of eyes) {
            const [x1, y1] = P(cornerA);
            const [x2, y2] = P(cornerB);
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            const dist = Math.hypot(cx - mx, cy - my);
            if (!best || dist < best.dist)
              best = { mx, my, eyeWidth: Math.hypot(x2 - x1, y2 - y1), dist };
          }
          if (best && best.eyeWidth > 0) {
            const reach = best.eyeWidth * 6;
            context.beginPath();
            context.moveTo(cx, cy);
            context.lineTo(
              cx + ((cx - best.mx) / best.eyeWidth) * reach,
              cy + ((cy - best.my) / best.eyeWidth) * reach,
            );
            context.strokeStyle = "rgba(157,232,220,.8)";
            context.lineWidth = 1;
            context.stroke();
          }
        }
      }

      if (on[LAYER.headPose] && frame.matrix) {
        const m = frame.matrix;
        const [ox, oy] = P(1); // nose tip
        const length = 70;
        const axes = [
          [m[0], m[1], m[2], AMBER, "X"],
          [m[4], m[5], m[6], ACCENT, "Y"],
          [m[8], m[9], m[10], CYAN, "Z"],
        ];
        for (const [x, y, z, color, label] of axes) {
          const norm = Math.hypot(x, y, z) || 1;
          // Flip x for the mirrored view and y because screen y points down.
          const ex = ox - (x / norm) * length;
          const ey = oy - (y / norm) * length;
          context.beginPath();
          context.moveTo(ox, oy);
          context.lineTo(ex, ey);
          context.strokeStyle = color;
          context.lineWidth = 2;
          context.stroke();
          context.fillStyle = color;
          context.font = `9px ${MONO}`;
          context.fillText(label, ex + 3, ey + 3);
        }
      }

      if (on[LAYER.box]) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < Math.min(lm.length, 468); i++) {
          const [x, y] = P(i);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        const pad = 10;
        context.strokeStyle = "rgba(182,240,130,.7)";
        context.lineWidth = 1;
        context.strokeRect(
          minX - pad,
          minY - pad,
          maxX - minX + pad * 2,
          maxY - minY + pad * 2,
        );
        context.font = `9px ${MONO}`;
        context.fillStyle = ACCENT;
        const label = `FACE 01  EAR ${frame.ear.toFixed(2)}  OPEN ${Math.round(frame.openness * 100)}%  ${frame.gazeOnScreen ? "ON SCREEN" : "OFF SCREEN"}`;
        context.fillText(label, minX - pad, Math.max(10, minY - pad - 5));
      }

      if (on[LAYER.movement]) {
        const top = Object.entries(frame.blendshapes)
          .filter(([name]) => name !== "_neutral")
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8);
        const x = width - 190;
        let y = 44;
        context.font = `9px ${MONO}`;
        context.fillStyle = "rgba(12,17,14,.7)";
        context.fillRect(x - 8, y - 14, 186, top.length * 14 + 12);
        for (const [name, score] of top) {
          context.fillStyle = "#aab4ae";
          context.fillText(name, x, y);
          context.fillStyle = "rgba(182,240,130,.25)";
          context.fillRect(x + 112, y - 6, 56, 4);
          context.fillStyle = ACCENT;
          context.fillRect(x + 112, y - 6, 56 * score, 4);
          y += 14;
        }
      }
    }

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [frameRef, connectionsRef]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 size-full"
    />
  );
}
