import { Link } from 'react-router-dom';
import heroImg from '../assets/hero.png';
import { Brand } from '../components/Brand';

const FEATURES = [
  {
    title: 'Modo Single',
    desc: '1 foto vira um vídeo de ~8s com um movimento de câmera cinematográfico (dolly, travelling ou drone).',
  },
  {
    title: 'Modo Tour',
    desc: 'De 2 a 5 fotos viram um percurso contínuo que "dá a volta" pelo ambiente, encadeadas num vídeo só.',
  },
  {
    title: 'Fidelidade ao render',
    desc: 'A IA preserva a geometria e os materiais — paredes retas, móveis no lugar, sem deformações.',
  },
];

const STEPS = [
  { n: '1', title: 'Faça upload', desc: 'Suba de 1 a 5 fotos do ambiente.' },
  { n: '2', title: 'Escolha o movimento', desc: 'Single com preset ou tour ordenado.' },
  { n: '3', title: 'Receba o vídeo', desc: 'Acompanhe em tempo real e baixe o MP4.' },
];

export default function Home() {
  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="mx-auto flex max-w-5xl items-center justify-between p-6">
        <Brand />
        <Link
          to="/login"
          className="rounded-lg border border-gray-700 px-4 py-2 text-sm text-white transition hover:bg-gray-900"
        >
          Entrar
        </Link>
      </header>

      {/* Hero */}
      <section className="mx-auto grid max-w-5xl items-center gap-10 px-6 py-12 md:grid-cols-2 md:py-20">
        <div className="animate-in flex flex-col gap-6">
          <h1 className="text-4xl font-semibold leading-tight text-white md:text-5xl">
            Transforme seus renders em{' '}
            <span className="brand-text">vídeos cinematográficos</span>
          </h1>
          <p className="text-lg text-gray-400">
            Faça upload de 1 a 5 fotos de um ambiente e receba um vídeo curto com
            movimento de câmera gerado por IA, preservando a fidelidade das
            imagens.
          </p>
          <div className="flex gap-3">
            <Link
              to="/login"
              className="btn-brand rounded-lg px-5 py-2.5 text-sm font-medium transition"
            >
              Começar agora
            </Link>
            <a
              href="#como-funciona"
              className="rounded-lg border border-gray-700 px-5 py-2.5 text-sm text-white transition hover:bg-gray-900"
            >
              Como funciona
            </a>
          </div>
          <p className="text-xs text-gray-500">
            Novos usuários ganham 5 créditos para testar.
          </p>
        </div>

        <div className="animate-in overflow-hidden rounded-2xl border border-gray-800 shadow-2xl shadow-black/40 transition duration-300 hover:border-gray-700">
          <img
            src={heroImg}
            alt="Exemplo de ambiente"
            className="w-full object-cover transition duration-500 hover:scale-[1.02]"
          />
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-5xl px-6 py-12">
        <div className="grid gap-4 md:grid-cols-3">
          {FEATURES.map((f) => (
            <div
              key={f.title}
              className="rounded-xl border border-gray-800 bg-gray-900/40 p-5 transition duration-200 hover:-translate-y-0.5 hover:border-gray-700 hover:bg-gray-900/70"
            >
              <h3 className="text-sm font-semibold text-white">{f.title}</h3>
              <p className="mt-2 text-sm text-gray-400">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Como funciona */}
      <section id="como-funciona" className="mx-auto max-w-5xl px-6 py-12">
        <h2 className="text-2xl font-semibold text-white">Como funciona</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.n} className="flex flex-col gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/15 text-sm font-semibold text-accent">
                {s.n}
              </span>
              <h3 className="text-sm font-semibold text-white">{s.title}</h3>
              <p className="text-sm text-gray-400">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA final */}
      <section className="mx-auto max-w-5xl px-6 py-16 text-center">
        <h2 className="text-2xl font-semibold text-white">
          Pronto para dar vida aos seus ambientes?
        </h2>
        <Link
          to="/login"
          className="btn-brand mt-6 inline-block rounded-lg px-6 py-3 text-sm font-medium transition"
        >
          Criar conta grátis
        </Link>
      </section>

      <footer className="border-t border-gray-800 py-8 text-center text-xs text-gray-600">
        mov ARQ.
      </footer>
    </div>
  );
}
