export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-block animate-spin rounded-full border-2 border-gray-600 border-t-white ${className}`}
      role="status"
      aria-label="Carregando"
    />
  );
}

export function FullScreenLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <Spinner className="h-6 w-6" />
    </div>
  );
}
