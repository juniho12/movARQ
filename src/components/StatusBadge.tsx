const STYLES: Record<string, string> = {
  queued: 'bg-gray-700 text-gray-200',
  processing: 'bg-blue-500/20 text-blue-300',
  merging: 'bg-blue-500/20 text-blue-300',
  completed: 'bg-emerald-500/20 text-emerald-300',
  failed: 'bg-red-500/20 text-red-300',
};

const DOT: Record<string, string> = {
  queued: 'bg-gray-400',
  processing: 'bg-blue-400',
  merging: 'bg-blue-400',
  completed: 'bg-emerald-400',
  failed: 'bg-red-400',
};

const LABELS: Record<string, string> = {
  queued: 'Na fila',
  processing: 'Gerando',
  merging: 'Juntando',
  completed: 'Pronto',
  failed: 'Falhou',
};

const PULSE = new Set(['queued', 'processing', 'merging']);

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${
        STYLES[status] ?? 'bg-gray-700 text-gray-200'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${DOT[status] ?? 'bg-gray-400'} ${
          PULSE.has(status) ? 'animate-pulse' : ''
        }`}
      />
      {LABELS[status] ?? status}
    </span>
  );
}
