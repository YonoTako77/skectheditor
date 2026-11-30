import React, { useEffect, useRef } from 'react';
import { GridVariant, renderGrid } from '../utils/gridRenderer';

interface GridOverlayProps {
  visible: boolean;
  rows: number;
  cols: number;
  variant: GridVariant;
  color: string;
  opacity: number;
}

export const GridOverlay: React.FC<GridOverlayProps> = ({
  visible,
  rows,
  cols,
  variant,
  color,
  opacity,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible) return;

    const redraw = () => {
      renderGrid(canvas, rows, cols, variant, color);
    };

    redraw();

    const observer = new ResizeObserver(() => {
      redraw();
    });
    observer.observe(canvas);

    return () => {
      observer.disconnect();
    };
  }, [visible, rows, cols, variant, color]);

  if (!visible) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ opacity: Math.max(0, Math.min(1, opacity)) }}
      className="pointer-events-none absolute inset-0 z-20 h-full w-full"
    />
  );
};
