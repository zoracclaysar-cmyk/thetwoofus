import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { ConfettiEngine } from '../utils/confetti';

export interface ConfettiCanvasHandle {
  launchBurst: (seed: number, intensity?: 'standard' | 'finale') => void;
  spawnAmbientSpark: () => void;
  spawnSkyBurst: (xRatio: number, yRatio: number, count?: number) => void;
  clear: () => void;
}

interface ConfettiCanvasProps {
  onActiveParticlesChange?: (count: number) => void;
}

export const ConfettiCanvas = forwardRef<ConfettiCanvasHandle, ConfettiCanvasProps>(
  function ConfettiCanvas({ onActiveParticlesChange }, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const engineRef = useRef<ConfettiEngine | null>(null);
    const callbackRef = useRef(onActiveParticlesChange);
    callbackRef.current = onActiveParticlesChange;

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const engine = new ConfettiEngine(canvas, (count) => {
        callbackRef.current?.(count);
      });
      engineRef.current = engine;

      const handleResize = () => engine.resize();
      window.addEventListener('resize', handleResize);
      return () => {
        window.removeEventListener('resize', handleResize);
        engine.destroy();
        engineRef.current = null;
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        launchBurst: (seed: number, intensity: 'standard' | 'finale' = 'standard') => {
          engineRef.current?.launchBurst(seed, intensity);
        },
        spawnAmbientSpark: () => {
          engineRef.current?.spawnAmbientSpark();
        },
        spawnSkyBurst: (xRatio: number, yRatio: number, count = 48) => {
          engineRef.current?.spawnSkyBurst(
            window.innerWidth * xRatio,
            window.innerHeight * yRatio,
            count,
          );
        },
        clear: () => {
          engineRef.current?.clear();
        },
      }),
      [],
    );

    return (
      <canvas
        ref={canvasRef}
        data-testid="confetti-canvas"
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-30 h-full w-full"
      />
    );
  },
);
