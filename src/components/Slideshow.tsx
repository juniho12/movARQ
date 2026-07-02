import { useEffect, useRef, useState } from 'react';
import { Brand } from './Brand';
import type { PresentationSlides } from '../lib/presentation';

// Slideshow em tela cheia. onExit opcional (mostra "Sair" e Esc sai).
export function Slideshow({
  data,
  onExit,
}: {
  data: PresentationSlides;
  onExit?: () => void;
}) {
  const [i, setI] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const total = data.slides.length;

  const next = () => setI((v) => Math.min(v + 1, total - 1));
  const prev = () => setI((v) => Math.max(v - 1, 0));

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown'].includes(e.key)) {
        e.preventDefault();
        next();
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
        e.preventDefault();
        prev();
      } else if (e.key === 'Escape' && onExit) {
        onExit();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total]);

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else containerRef.current?.requestFullscreen?.();
  }

  const slide = data.slides[i];

  return (
    <div ref={containerRef} className="relative flex h-screen w-screen flex-col bg-black">
      <div className="flex flex-1 items-center justify-center overflow-hidden p-6">
        {slide.type === 'cover' && (
          <div className="flex animate-fade flex-col items-center gap-6 text-center">
            {data.logoUrl ? (
              <img src={data.logoUrl} alt="" className="max-h-28 object-contain" />
            ) : (
              <Brand size="lg" />
            )}
            <h1 className="text-4xl font-semibold text-white md:text-5xl">{data.title}</h1>
            {data.client && <p className="text-lg text-gray-400">{data.client}</p>}
          </div>
        )}

        {slide.type === 'image' && (
          <img
            key={i}
            src={slide.url}
            alt=""
            className="animate-fade max-h-full max-w-full object-contain"
          />
        )}

        {slide.type === 'video' && (
          <div key={i} className="relative flex max-h-full max-w-full">
            <video
              src={slide.url}
              autoPlay
              controls
              onEnded={next}
              className="max-h-full max-w-full object-contain"
            />
            {data.logoUrl && (
              <img
                src={data.logoUrl}
                alt=""
                className="pointer-events-none absolute bottom-[3%] right-[3%] w-[16%] opacity-90"
              />
            )}
          </div>
        )}
      </div>

      {/* Zonas de clique */}
      <button
        type="button"
        onClick={prev}
        aria-label="Anterior"
        className="absolute inset-y-0 left-0 w-1/4 cursor-w-resize"
      />
      <button
        type="button"
        onClick={next}
        aria-label="Próximo"
        className="absolute inset-y-0 right-0 w-1/4 cursor-e-resize"
      />

      {/* Controles superiores */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-4">
        <span className="pointer-events-auto rounded-md bg-black/50 px-2 py-1 text-xs text-gray-300">
          {i + 1} / {total}
        </span>
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={toggleFullscreen}
            className="rounded-md bg-black/50 px-3 py-1 text-xs text-gray-200 hover:text-white"
          >
            Tela cheia
          </button>
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="rounded-md bg-black/50 px-3 py-1 text-xs text-gray-200 hover:text-white"
            >
              Sair
            </button>
          )}
        </div>
      </div>

      {/* Setas inferiores */}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-4 p-4">
        <button
          type="button"
          onClick={prev}
          disabled={i === 0}
          className="rounded-lg bg-black/50 px-4 py-2 text-sm text-white disabled:opacity-30"
        >
          ‹
        </button>
        <button
          type="button"
          onClick={next}
          disabled={i === total - 1}
          className="rounded-lg bg-black/50 px-4 py-2 text-sm text-white disabled:opacity-30"
        >
          ›
        </button>
      </div>
    </div>
  );
}
