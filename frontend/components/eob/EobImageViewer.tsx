"use client";

import { useEffect, useRef } from "react";

import type { EobField } from "@/lib/api";

import { confidenceTone } from "./confidence";

interface Props {
  src: string;
  alt: string;
  fields: EobField[];
  activePath: string | null;
  showAll: boolean;
  threshold: number;
}

const PAD = 0.004;

function Rect({ box, className, strokeWidth }: { box: [number, number, number, number]; className: string; strokeWidth: number }) {
  const [x0, y0, x1, y1] = box;
  const x = Math.max(0, x0 - PAD);
  const y = Math.max(0, y0 - PAD);
  return (
    <rect
      x={x}
      y={y}
      width={Math.min(1, x1 + PAD) - x}
      height={Math.min(1, y1 + PAD) - y}
      rx={0.003}
      className={className}
      strokeWidth={strokeWidth}
      vectorEffect="non-scaling-stroke"
    />
  );
}

export function EobImageViewer({ src, alt, fields, activePath, showAll, threshold }: Props) {
  const active = fields.find((f) => f.path === activePath) ?? null;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const box = active?.box ?? null;

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const panel = wrapper?.parentElement;
    if (!wrapper || !panel || !box) return;
    if (panel.scrollHeight <= panel.clientHeight && panel.scrollWidth <= panel.clientWidth) return;
    const [x0, y0, x1, y1] = box;
    const top = wrapper.offsetTop + ((y0 + y1) / 2) * wrapper.offsetHeight - panel.clientHeight / 2;
    const left = wrapper.offsetLeft + ((x0 + x1) / 2) * wrapper.offsetWidth - panel.clientWidth / 2;
    panel.scrollTo({ top: Math.max(0, top), left: Math.max(0, left), behavior: "smooth" });
  }, [box]);

  return (
    <div ref={wrapperRef} className="relative m-auto inline-block max-w-full">
      <img src={src} alt={alt} className="block max-w-full rounded object-contain shadow-lg lg:max-h-[80vh]" />
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-hidden
      >
        {showAll &&
          fields
            .filter((f) => f.box && f.path !== activePath)
            .map((f) => <Rect key={f.path} box={f.box!} className={confidenceTone(f.confidence, threshold).box} strokeWidth={1} />)}
        {active?.box && (
          <>
            <Rect box={active.box} className="fill-yellow-300/35 stroke-yellow-400" strokeWidth={6} />
            <Rect box={active.box} className="fill-none stroke-indigo-600" strokeWidth={2} />
          </>
        )}
      </svg>
      {active && !active.box && (
        <p className="absolute inset-x-0 top-2 mx-auto w-fit rounded-md bg-slate-900/85 px-2 py-1 text-xs text-white">
          Location not found on the image for this field
        </p>
      )}
    </div>
  );
}
